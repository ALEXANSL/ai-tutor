import { countedPartsFixes } from "@/lib/counted-parts";
import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { coverNarration } from "@/lib/deck-opening";
import type { DeckCourse, NarratedDeck } from "@/lib/narrated-deck";
import { NO_EXAMPLE, NO_MAP, NO_SKETCH, editedOutlineSchema, type LessonSlide, type LessonSlidePlan } from "@/lib/lesson-slide-plan";
import { editedMathOutlineSchema } from "@/lib/math-deck";
import { briefForAuthor, DEFAULT_QUALITY_SETTINGS } from "@/lib/quality";
import {
  GATE_BUDGET_USD, lessonBudget, lessonTextBudget, GATE_CRITERIA, GATE_FIXES, GATE_MAX_ROUNDS, GATE_PICTURE_ROUNDS, afterCheck, criticalOf, cutSlides, gateIssues, gateReviewSchema, gateView, heldText, lastRound, narrationHash, startFix, withRound,
  type GateIssue, type GateRound, type ReleaseGate,
} from "@/lib/release-gate";
import { asksForChart } from "@/lib/chart-picture";
import { promisedVisualFixes } from "@/lib/promised-visuals";
import { quizFixes, settleQuizzes, NO_QUIZ } from "@/lib/slide-quiz";
import { hasServiceText, onlyCuts } from "@/lib/service-text";
import { sharedPrompt } from "./shared-prompt";
import { slideOnScreen } from "@/lib/slide-screen";
import { AiNotConfiguredError, ProviderError } from "@/server/ai/types";
import { forFamily } from "@/server/db/family-scope";
import { promptSection } from "@/server/prompt-sections";
import { REVIEW_SEARCHES } from "@/server/quality/review";
import { ownerRules, qualitySettings } from "@/server/quality/rules";
import { loadDeckBackup, removeDeckBackup, removeDeckWork, saveDeckWork } from "./backup";
import { IMAGE_RULES } from "./image-rules";
import { lessonMaterial } from "./textbook";
import { checkAnswers } from "./math/check-answers";
import { factStep } from "./facts";
import { sketchProblems } from "./math/sketch";
import { solutionFixes } from "./math/solution-check";
import { updateDeck } from "./store";
import { DECK_PART_SLIDES, callDeckTeam, courseTeamAddendum, deckPromptSection, finalPlan, mathTeamAddendum, outOfFunds, subjectTeamAddendum, ukrainianTextFixes } from "./team";

/**
 * D-265: the release gate at work (rules in lib/release-gate.ts). One model call per background step:
 * the reviewer reads the final slides, the editor rewrites the slides it named, the reviewer reads only
 * those again. After two fixes a remark is settled by code: the picture or the slide leaves the lesson.
 * The same reviewer then judges the finished pictures. Only after that does the lesson get its files and
 * its voice.
 */
type Generated = NonNullable<NarratedDeck["generated"]>;
type Plan = LessonSlidePlan;

export const LOOKED_KINDS: ReadonlySet<string> = new Set(["ai", "photo", "diagram"]);
/** Pictures the vision check looks at: generated or found ones (maps and the author's own screenshots are exact). */
export const hasCheckedPicture = (slide: LessonSlide) => !!slide.visual?.path && LOOKED_KINDS.has(slide.visual.kind) && !slide.figure;

/** A picture or a map was ordered, but nothing was found or drawn: the voice then talks about an empty place. */
export const lostPicture = (slide: LessonSlide) => slide.visual?.kind === "none" && ["photo", "illustration", "map"].includes(slide.visualType ?? "") && !slide.pictureOff && !slide.cover && !slide.outro;
const lostPictureIssue = (slide: LessonSlide, number: number): GateIssue => ({ slide: number, severity: "critical", where: "picture",
  problem: slide.visualType === "map" ? "Карту не намальовано: місця без назв чи координат." : `Зображення не знайдено${slide.photoQuery?.trim() ? ` за запитом «${slide.photoQuery.trim().slice(0, 80)}»` : ""}, слайд порожній.`,
  fix: slide.visualType === "map" ? "Дай у places назву й точні координати кожного місця." : "Дай інший точний запит: photoQuery — назва статті англійської Вікіпедії про цей предмет, imagePrompt — той самий предмет чи сцена." });

async function subjectName(family: string, subjectId: string) {
  if (!subjectId) return null;
  try { return (await forFamily(family).select("subjects", "name_uk").eq("id", subjectId).maybeSingle<{ name_uk: string }>()).data?.name_uk?.trim() || null; }
  catch { return null; }
}

async function gateSystem(family: string, deck: NarratedDeck, role: "review" | "editor", section: string) {
  const course = deck.generated?.course, math = deck.generated?.math;
  const charter = course?.news ? promptSection("deck_course.md", "charter_news") : course?.audience === "adult" ? promptSection("deck_course.md", "charter_adult") : deckPromptSection("charter");
  // D-268 (Alex 2027-01-01: «рецензент має перевіряти факти та якість збірки, а не шукати покращення»): the
  // reviewer gets the check itself and what is checked in this subject, not the rules on how to write a lesson.
  if (role === "review") return [...(course ? [charter] : []), deckPromptSection(section)].join("\n\n")
    + (math ? `\n\n${promptSection("math_deck.md", "gate")}` : "")
    + (course?.audience === "adult" ? "" : subjectTeamAddendum(role, await subjectName(family, deck.subjectId)))
    + (course ? courseTeamAddendum(role, course) + "\n\nФормат відповіді й що вважати помилкою — лише те, що описано в розділі перевірки: правила курсу кажуть, яким має бути модуль, а не що тобі покращувати." : "");
  const rules = await ownerRules(family, [course?.audience === "adult" ? "adult_course" : "lesson"]);
  return [charter, deckPromptSection(section), `Правила зображень:\n${IMAGE_RULES}`, deckPromptSection("speech"), rules].join("\n\n")
    + (math ? mathTeamAddendum(role, math.format) : "")
    + (course?.audience === "adult" ? "" : subjectTeamAddendum(role, await subjectName(family, deck.subjectId)))
    + courseTeamAddendum(role, course);
}

export { asksForChart } from "@/lib/chart-picture";

/** What code can check exactly: numbers, missing solutions, a foreign language, technical labels in the voice. */
export function codeIssues(plan: Pick<Plan, "slides">, generated: Pick<Generated, "math" | "course">, shortened = false): GateIssue[] {
  const slides = plan.slides;
  const last = slides.at(-1)?.outro ? slides.length - 1 : slides.length;
  const inside = (slide: number) => Math.max(slides[0]?.cover ? 2 : 1, Math.min(slide, last));
  const issue = (slide: number, where: GateIssue["where"], problem: string, fix: string): GateIssue => ({ slide: inside(slide), severity: "critical", where, problem, fix });
  return [
    // A slide taken out on purpose is not a missing solution.
    ...(generated.math ? [...checkAnswers(slides), ...(shortened ? [] : solutionFixes(slides, generated.math))].map(f => issue(f.slide, "screen", f.problem, f.fix)) : []),
    ...(generated.course?.language === "en" ? ukrainianTextFixes(slides).map(f => issue(f.slide, "narration", f.problem, f.fix)) : []),
    ...slides.flatMap((slide, i) => !slide.visual && slide.visualType !== "map" && asksForChart(slide.imagePrompt) ? [issue(i + 1, "picture", "Діаграму, шкалу, таблицю чи карту замовлено малюнком ШІ: кількість стовпчиків, поділок і країн на ньому буде неправильною.",
      "Дай точний візуал, який малює код: diagram bars чи scale, таблицю в example, map або sketch. Якщо він на слайді вже є, прибери діаграму з imagePrompt і опиши предмет чи сцену.")] : []),
    ...[...countedPartsFixes(slides), ...quizFixes(slides, generated.course?.language === "en", !shortened)].map(f => issue(f.slide, "screen", f.problem, f.fix)),
    ...promisedVisualFixes(slides).map(f => issue(f.slide, "screen", f.problem, f.fix)),
    ...slides.flatMap((slide, i) => { const wrong = sketchProblems(slide.sketch); return wrong ? [issue(i + 1, "screen", wrong.problem, wrong.fix)] : []; }),
    ...slides.flatMap((slide, i) => hasServiceText(slide.narration) ? [issue(i + 1, "narration", "Голос зачитує службовий напис («Текст на екрані», «Текст озвучення» або номер сторінки).", "Прибери службові написи й повтор того самого уривка.")] : []),
  ];
}

export interface GateCheckContext { family: string; id: string; deck: NarratedDeck; plan: Plan; known?: GateIssue[]; /** Remarks the editor has just worked on: the reader says which are still there. */ fixed?: GateIssue[]; round: number; reserve?: boolean; flex?: boolean; search?: boolean; /** The only reading of a new lesson: it may search whatever the research setting says. */ single?: boolean; /** Parts read by an earlier, interrupted step; given: an interrupted reading throws PartlyRead instead of losing what is paid. */ read?: NonNullable<ReleaseGate["read"]> }

/** Some parts of the reading are answered, another one failed: the answers are kept and only the rest is asked again. */
class PartlyRead extends Error { constructor(readonly parts: NonNullable<ReleaseGate["read"]>) { super("the reading goes on with the parts that are left"); } }

/** A long lesson is read in parts by separate calls (each sees all the slides, but answers for its own):
 * one reading of 45 slides missed mistakes and named them only a few checks later. */
export const GATE_PART_SLIDES = 15;
const PARTS_MAX = 3;
export function reviewParts(total: number): number[][] {
  const parts = Math.min(PARTS_MAX, Math.max(1, Math.ceil(total / GATE_PART_SLIDES))), size = Math.ceil(total / parts);
  return Array.from({ length: parts }, (_, i) => Array.from({ length: Math.min(size, total - i * size) }, (_, n) => i * size + n + 1)).filter(part => part.length);
}

const shownSlide = (slide: LessonSlide, i: number) => ({ slide: i + 1, ...slideOnScreen(slide), ...(slide.pictureOff ? { pictureRemoved: true } : {}), narration: slide.narration });

/** D-266: how much of the textbook a check of a few changed slides gets. The whole material went with every
 * one of up to ten checks, and that was the largest part of what repairs cost. */
const RECHECK_MATERIAL = 24_000;
async function sources(family: string, generated: Generated, max = 120_000) {
  const material = await lessonMaterial(family, generated).catch(() => generated.source ?? "");
  const research = generated.team?.research;
  return { lesson: material.slice(0, max), factSheet: generated.team?.factSheet ?? null, research: research && !("skipped" in research) ? briefForAuthor(research) : null };
}

/** One paid reading of the whole lesson exactly as the viewer sees it. */
export async function reviewSlides({ family, id, deck, plan, known, fixed, round, reserve = false, flex = true, search = false, single = false, read }: GateCheckContext): Promise<GateRound> {
  const generated = deck.generated!;
  const slides = plan.slides.map(shownSlide);
  const settings = await qualitySettings(family).catch(() => DEFAULT_QUALITY_SETTINGS);
  const system = await gateSystem(family, deck, "review", "final_gate");
  const base = { title: deck.title, total: plan.slides.length, slides, ...await sources(family, generated), ...(known?.length ? { knownIssues: known } : {}), ...(fixed?.length ? { fixedBefore: fixed } : {}) };
  const parts = reviewParts(plan.slides.length);
  const ask = (part: number[]) => callDeckTeam(family, id, "review", reserve, {
    system,
    // The part comes last: the calls share everything before it, and that share is paid in full only once.
    prompt: parts.length > 1 ? sharedPrompt(base, { onlySlides: [part[0], part.at(-1)] }) : JSON.stringify(base),
    schema: gateReviewSchema,
  }, search && (single || settings.research) ? REVIEW_SEARCHES : 0, flex).then(({ result, model }) => ({ ...result, model }));
  // The first part alone: the others then find the shared text remembered and do not pay for it again.
  const left = parts.filter(part => !read?.[part[0]!]), first = await Promise.allSettled(left.slice(0, 1).map(ask));
  // A service that did not answer the first is not asked for the rest: every request may be charged.
  const results = [...first, ...first[0]?.status === "rejected" ? [] : await Promise.allSettled(left.slice(1).map(ask))];
  const answered = { ...read, ...Object.fromEntries(results.flatMap((result, i) => result.status === "fulfilled" ? [[left[i]![0]!, result.value]] : [])) };
  const failed = results.find(result => result.status === "rejected");
  if (failed) throw read && Object.keys(answered).length > Object.keys(read).length ? new PartlyRead(answered) : failed.reason;
  const answers = parts.map(part => answered[part[0]!]!);
  const own = answers.flatMap((answer, i) => answer.issues.filter(issue => parts[i]!.includes(Math.round(issue.slide)) || issue.slide > plan.slides.length));
  return {
    round, stage: "text", issues: gateIssues({ issues: [...(known ?? []), ...own] }, plan, codeIssues(plan, generated, !!deck.gate?.cut?.length)),
    summary: answers.map(answer => answer.summary.trim()).join(" ").slice(0, 700),
    scores: Object.fromEntries(GATE_CRITERIA.map(key => [key, Math.min(...answers.map(answer => answer.scores[key] ?? 5))])),
    model: answers[0]!.model, at: new Date().toISOString(), deep: true,
  };
}

/** Slides whose words call an AI picture a photo or a map: the ordered photo was not found. */
const calledPhoto = (plan: Plan) => promisedVisualFixes(plan.slides).map(fix => fix.slide).filter(n => plan.slides[n - 1]?.visual?.kind === "ai");

/**
 * D-268: the finished pictures are judged without another reading. The picture check has looked at each of them
 * and answered item by item what is missing from the order; here code collects those answers, the pictures that
 * were not found, and (`first`) words that call an AI picture a photo because the real photo was not found.
 */
export function pictureRound(plan: Plan, round: number, first: boolean): GateRound {
  const honest = first ? calledPhoto(plan) : [];
  const issues = plan.slides.flatMap((slide, i): GateIssue[] => {
    const number = i + 1, one = (problem: string, fix: string): GateIssue[] => [{ slide: number, severity: "critical", where: "picture", problem, fix }];
    if (lostPicture(slide)) return [lostPictureIssue(slide, number)];
    if (honest.includes(number)) return one("Справжнього фото на слайді немає, його замінив малюнок ШІ, а голос чи підпис посилається на фото або карту.", "Назви картинку малюнком («на малюнку», «так це може виглядати») або дай інший точний photoQuery.");
    if (!hasCheckedPicture(slide) || slide.pictureOk) return [];
    return slide.doubt ? one(`${slide.doubt}${slide.seen ? ` Насправді на картинці: ${slide.seen}` : ""}`, "Якщо потрібний предмет на картинці є, узгодь із нею голос і підпис. Якщо ні, дай інший точний запит або візуал, який малює програма.") : [];
  });
  return { round, stage: "pictures", issues: gateIssues({ issues }, plan), summary: issues.length ? "Частина картинок не показує замовленого." : "Усі картинки показують те, що замовив автор.", scores: {}, model: "code", at: new Date().toISOString() };
}

export const recheckSchema = z.object({
  /** One answer to each remark, by its number `n`. */
  remarks: z.array(z.object({ n: z.number(), solved: z.boolean(), left: z.string(), fix: z.string() })),
  /** Only what the change itself broke, or a plain error of fact in the changed words. */
  newIssues: gateReviewSchema.shape.issues,
  /** Slides that make no sense without a slide from `lastChance` whose remark is still not solved. */
  removeTogether: z.array(z.number()),
  summary: z.string(),
});

/**
 * The check after a fix: only the changed slides, and first of all whether what was asked for is done.
 * Remarks about any other slide are not taken: a lesson read whole every time never came to an end.
 */
async function recheckSlides(family: string, id: string, deck: NarratedDeck, plan: Plan, gate: ReleaseGate, reserve: boolean) {
  const generated = deck.generated!, scope = gate.scope!, asked = (gate.fixing ?? []).filter(issue => scope.includes(issue.slide));
  const near = [...new Set(scope.flatMap(n => [n - 2, n - 1, n + 1, n + 2]))].filter(n => plan.slides[n - 1] && !scope.includes(n)).sort((a, b) => a - b);
  const lastChance = scope.filter(n => (gate.tries?.[n] ?? 0) >= GATE_FIXES);
  const answer = await callDeckTeam(family, id, "review", reserve, {
    system: await gateSystem(family, deck, "review", "gate_recheck"),
    prompt: JSON.stringify({
      title: deck.title, total: plan.slides.length, ...await sources(family, generated, RECHECK_MATERIAL),
      slides: scope.map(n => shownSlide(plan.slides[n - 1]!, n - 1)),
      neighbours: near.map(n => ({ slide: n, heading: plan.slides[n - 1]!.heading, narration: plan.slides[n - 1]!.narration })),
      remarks: asked.map((issue, n) => ({ n: n + 1, ...issue })), ...(lastChance.length ? { lastChance } : {}),
    }),
    schema: recheckSchema,
  }, 0, !deck.retry?.failures);
  const { remarks, newIssues, removeTogether, summary } = answer.result;
  const left: GateIssue[] = [], silent: GateIssue[] = [];
  asked.forEach((issue, i) => {
    const answers = remarks.filter(answer => Math.round(answer.n) === i + 1), no = answers.find(answer => !answer.solved);
    // A remark the reviewer passed over in silence is not solved: it goes back to the editor as it was.
    if (!answers.length) silent.push(issue);
    else if (no) left.push({ ...issue, problem: no.left.trim() || issue.problem, fix: no.fix.trim() || issue.fix });
  });
  const byCode = codeIssues(plan, generated, !!gate.cut?.length).filter(issue => scope.includes(issue.slide));
  const last = lastRound(gate), carried = (gateView({ ...gate, accepted: undefined })?.minor ?? []).filter(issue => !scope.includes(issue.slide));
  const round: GateRound = {
    round: gate.round + 1, stage: "text", scope, summary: summary.trim().slice(0, 700), scores: last?.scores ?? {}, model: answer.model, at: new Date().toISOString(),
    issues: gateIssues({ issues: [...left, ...silent, ...newIssues.filter(issue => scope.includes(Math.round(issue.slide))), ...carried] }, plan, byCode),
  };
  const unsolved = [...new Set([...left, ...byCode].filter(issue => issue.severity === "critical").map(issue => issue.slide))];
  return { round, unsolved, together: removeTogether.map(Math.round).filter(n => plan.slides[n - 1]) };
}

/** The slide in the shape the editor reads and returns. */
function draftOf(slide: LessonSlide, math: boolean) {
  const base = { heading: slide.heading, takeaway: slide.takeaway, caption: slide.caption, visualType: slide.visualType ?? "none", places: slide.places ?? [], map: slide.map ?? NO_MAP,
    photoQuery: slide.photoQuery ?? "", imagePrompt: slide.imagePrompt ?? "", mustShow: slide.mustShow ?? [], diagram: slide.diagram ?? { layout: "cards" as const, items: [] }, sketch: { ...NO_SKETCH, ...slide.sketch }, quiz: slide.quiz ?? NO_QUIZ, narration: slide.narration };
  return math ? { ...base, board: slide.board ?? [], figure: slide.figure ?? "" } : { ...base, example: slide.example ?? NO_EXAMPLE };
}

/** D-266: the picture beside a scheme is only a decoration. When it does not show the topic (994 of 1571
 * did not), it leaves at once: no reviewer, editor and second picture are paid for it. */
export function withoutWrongDecoration(slide: LessonSlide): LessonSlide {
  if (slide.visual?.kind !== "diagram" || !slide.visual.path || !slide.doubt) return slide;
  const { seen: _seen, doubt: _doubt, pictureOk: _ok, ...rest } = slide;
  return { ...rest, looked: true, imagePrompt: "", visual: { kind: "diagram" } };
}

/** What the checks and repairs of this lesson have cost since they started (`whole`: everything the lesson
 * has cost since its first step); unknown counts as nothing. */
async function gateSpent(family: string, id: string, since: string | undefined, whole = false) {
  if (!since) return 0;
  try {
    const calls = forFamily(family).select("ai_calls", "cost_usd").eq("ref_id", id).gte("created_at", since);
    const { data } = await (whole ? calls : calls.in("role", ["deck.review", "deck.editor", "deck.slide_check"])).limit(1000);
    return ((data ?? []) as unknown as { cost_usd: number | string | null }[]).reduce((sum, call) => sum + (Number(call.cost_usd) || 0), 0);
  } catch { return 0; }
}

/** The slide without its picture; a scheme, an example or a board drawn by code stays. */
export function withoutPicture(slide: LessonSlide): LessonSlide {
  const { looked: _looked, seen: _seen, doubt: _doubt, pictureOk: _ok, ...rest } = slide;
  const drawn = rest.diagram?.items.length ? { visualType: "diagram" as const, visual: { kind: "diagram" as const } }
    : { visualType: "none" as const, visual: { kind: rest.example && rest.example.kind !== "none" ? "example" as const : "none" as const } };
  return { ...rest, figure: undefined, places: [], map: undefined, photoQuery: "", imagePrompt: "", ...drawn, pictureOff: true };
}

const visualKey = (slide: LessonSlide) => JSON.stringify([slide.visualType, slide.places ?? [], slide.map ?? null, slide.sketch ?? null, slide.photoQuery ?? "", slide.imagePrompt ?? "", slide.diagram ?? null, slide.figure ?? "", slide.example?.kind ?? "none"]);

/**
 * Puts the editor's slides into the plan. A picture nobody complained about stays (and is not paid for
 * again). A slide whose picture was taken off never gets another one. The author's text of a literary
 * work may only be cut, never rewritten.
 */
export function applyEdits(plan: Plan, edits: { number: number; slide: unknown }[], generated: Pick<Generated, "math" | "course">, title: string): Plan {
  const slides = [...plan.slides];
  for (const { number, slide } of edits) {
    const old = slides[number - 1];
    if (!old || old.cover || old.outro) continue;
    const next = finalPlan(title, [slide], {}, generated.math, generated.course).slides[1]!;
    if (old.reading) {
      next.reading = true;
      next.narration = onlyCuts(old.narration, next.narration) ? next.narration : old.narration;
    }
    const { looked: _looked, seen: _seen, doubt: _doubt, pictureOk: _ok, ...clean } = next;
    if (old.pictureOff) { slides[number - 1] = withoutPicture(clean); continue; }
    const sameRequest = visualKey(next) === visualKey(old);
    const sameWords = next.narration === old.narration && next.caption === old.caption && next.heading === old.heading && next.takeaway === old.takeaway;
    // A real object is still shown by an AI picture: its photo is looked for again (an old lesson got none
    // because downloads failed). Nothing found means the same picture from the store, at no cost.
    const photoMissing = next.visualType === "photo" && old.visual?.kind === "ai" && !!next.photoQuery?.trim();
    if (sameRequest && old.visual && !(photoMissing && !old.pictureOk)) {
      // The editor kept the picture and changed the words (or the board): the picture is looked at again with them (a cent).
      const accepted = sameWords && old.pictureOk;
      slides[number - 1] = { ...clean, visual: next.visual ?? old.visual, ...(old.mustShow ? { mustShow: old.mustShow } : {}), ...(accepted || !hasCheckedPicture(old) ? { ...(old.looked ? { looked: old.looked } : {}), ...(old.seen ? { seen: old.seen } : {}) } : {}), ...(accepted ? { pictureOk: true } : {}) };
      continue;
    }
    // Another order is drawn once: the one free second attempt of this slide is already used (D-268: three pictures at most).
    slides[number - 1] = { ...clean, ...(old.redrawn ? { redrawn: true as const } : {}) };
  }
  return { slides: settleQuizzes(slides, generated.course?.language === "en") };
}

/** The title slide has no author: its list comes from the plan of the lesson. A wrong promise is dropped. */
export function fixCover(plan: Plan, title: string, course?: DeckCourse): Plan {
  const cover = plan.slides[0];
  if (!cover?.cover || !cover.promise?.length) return plan;
  const { promise: _promise, ...rest } = cover;
  return { slides: [{ ...rest, narration: coverNarration(cover.heading || title, [], course) }, ...plan.slides.slice(1)] };
}

async function editSlides(family: string, id: string, deck: NarratedDeck, plan: Plan, gate: ReleaseGate, numbers: number[], reserve: boolean) {
  const generated = deck.generated!, math = !!generated.math;
  const issues = (gate.fixing ?? []).filter(issue => numbers.includes(issue.slide));
  const near = [...new Set(numbers.flatMap(n => [n - 1, n + 1]))].filter(n => plan.slides[n - 1] && !numbers.includes(n)).sort((a, b) => a - b);
  const removed = numbers.filter(n => plan.slides[n - 1]!.pictureOff), again = numbers.filter(n => (gate.tries?.[n] ?? 0) > 0);
  const request = {
    system: await gateSystem(family, deck, "editor", "gate_editor"),
    prompt: JSON.stringify({
      title: deck.title, slideNumbers: numbers, issues, ...(again.length ? { secondAttempt: again } : {}),
      ...(removed.length ? { picturesRemoved: removed } : {}),
      slides: numbers.map(n => { const slide = plan.slides[n - 1]!; return { ...draftOf(slide, math), ...(slide.reading ? { reading: true } : {}), ...(slide.seen ? { pictureShows: slide.seen, pictureKind: slide.visual?.kind === "photo" ? "справжнє фото" : "малюнок ШІ" } : {}) }; }),
      neighbours: near.map(n => ({ slide: n, heading: plan.slides[n - 1]!.heading, narration: plan.slides[n - 1]!.narration })),
      ...(generated.course?.media?.length ? { ownMedia: generated.course.media.map((item, i) => ({ key: `own-${i + 1}`, caption: item.caption })) } : {}),
      factSheet: generated.team?.factSheet ?? null,
    }),
  };
  const flex = !deck.retry?.failures;
  const answer = math ? await callDeckTeam(family, id, "editor", reserve, { ...request, schema: editedMathOutlineSchema }, 0, flex) : await callDeckTeam(family, id, "editor", reserve, { ...request, schema: editedOutlineSchema }, 0, flex);
  const slides = answer.result.slides;
  if (slides.length !== numbers.length || slides.some(s => !s.heading.trim() || !s.narration.trim())) throw new Error("ШІ повернув неповний план презентації.");
  return applyEdits(plan, numbers.map((number, i) => ({ number, slide: slides[i] })), generated, deck.title);
}

/** Nothing is released: a repaired lesson gets its old version back, a new one waits with its remarks. */
async function hold(family: string, id: string, deck: NarratedDeck, gate: ReleaseGate, left = lastRound(gate)?.issues ?? []) {
  const held: ReleaseGate = { ...gate, status: "held", todo: undefined, fixing: undefined };
  const backup = gate.repair ? await loadDeckBackup(family, id) : undefined;
  if (backup) {
    const plan = deck.generated?.plan;
    if (plan && gate.untouched && planKey(plan) !== gate.untouched) await saveDeckWork(family, id, { from: gate.untouched, slides: plan.slides, issues: left });
    const { revision: _revision, ...saved } = backup;
    // The remarks shown must belong to the text that came back, not to the one that was given up.
    const old = lastRound(backup.gate);
    await updateDeck(family, id, deck, { ...saved, retry: null, gate: { ...(old ? withRound(held, old) : held), hash: narrationHash(backup.slides) } });
    await removeDeckBackup(family, id);
    return;
  }
  await updateDeck(family, id, deck, { state: "error", retry: null, error: heldText(held), gate: held });
}

/** True while the lesson must not get its files, voice or video yet and the gate has a step to make. */
export const gateDue = (deck: NarratedDeck) => !!deck.generated?.plan && (deck.gate?.status === "check" || deck.gate?.status === "fix");

/** Pictures are ready and looked at, but some of them are not settled yet. */
export const picturesDue = (deck: NarratedDeck) => deck.gate?.status === "pictures" && !!deck.generated?.plan
  && (deck.generated.plan.slides.some(slide => lostPicture(slide) || (hasCheckedPicture(slide) && !!slide.seen && !slide.pictureOk))
    || (!deck.gate.pictureRounds && calledPhoto(deck.generated.plan).length > 0));

/** A new cause (another picture, words freed from a picture) gets a fix of its own. */
const freshTries = (gate: ReleaseGate, slides: ReadonlySet<number>) => Object.fromEntries(Object.entries(gate.tries ?? {}).map(([n, count]) => [n, slides.has(Number(n)) ? Math.min(count, 1) : count]));

export async function runGateStep(family: string, id: string, deck: NarratedDeck) {
  const generated = deck.generated!, plan = generated.plan!;
  const since = deck.gate!.since ?? new Date().toISOString();
  // Too expensive already: this counts as the last round, so what is wrong is taken out, not rewritten.
  // D-267: a new lesson has one limit for everything. Its remarks are still corrected once; what that did not
  // help, or what comes up later, is not rewritten above the limit.
  const begun = deck.gate!.repair ? undefined : generated.team?.since;
  // What only the finished slide shows gets its one correction too: two good slides left the trial lesson
  // over a picture and a label that one cheap edit would have put right (2027-01-01).
  const limit = deck.gate!.status === "fix" && generated.eyeRounds ? lessonBudget(plan.slides.length) : lessonTextBudget(plan.slides.length);
  const over = begun ? (deck.gate!.round >= 2 || !!deck.gate!.scope?.length) && await gateSpent(family, id, begun, true) >= limit
    : await gateSpent(family, id, deck.gate!.since) >= GATE_BUDGET_USD;
  // Its author worked from facts with quotes and sources, so the one reading checks the facts too.
  const single = !!generated.team?.single && !deck.gate!.repair;
  const gate: ReleaseGate = { ...deck.gate!, since, ...(over ? { round: Math.max(deck.gate!.round, GATE_MAX_ROUNDS) } : {}) };
  const facts = gate.facts;
  const role = gate.status === "fix" ? "editor" as const : "review" as const;
  const reserve = !!gate.fallback?.includes(role);
  const save = (next: ReleaseGate, nextPlan?: Plan) => updateDeck(family, id, deck, { retry: null, gate: next, ...(nextPlan ? { generated: { ...generated, plan: nextPlan } } : {}) });
  try {
    // What is already known is fixed first: reading a lesson whole to be told the same, then reading the
    // corrected slides again, spent the whole limit before the editor was done (2027-01-01).
    if (gate.status === "check" && gate.round === 0 && gate.repair && !gate.early && !gate.scope?.length && criticalOf(gate.fixing ?? []).length) {
      await save({ ...startFix(gate, gate.fixing!), early: gate.fixing });
      return { requeue: true as const };
    }
    // The limit ran out before the lesson was read whole: it is not released on the known remarks alone.
    // The corrected slides are kept, and the next repair fixes only what is left, then reads.
    if (over && gate.early && !(gate.status === "check" && facts?.done)) {
      await hold(family, id, deck, gate, gate.status === "fix" ? (gate.fixing ?? []).filter(issue => gate.todo?.includes(issue.slide)) : []);
      return;
    }
    if (gate.status === "fix") {
      const early = gate.round === 0 && !!gate.early;
      const todo = gate.todo ?? [];
      // Over the limit the rest is not rewritten: the last check takes out what is still wrong. Only words
      // that speak of a removed picture are still freed from it, otherwise the whole slide would go.
      if (over && gate.fixing?.some(issue => issue.where !== "picture")) {
        const scope = [...new Set(gate.fixing.map(issue => issue.slide))].filter(n => plan.slides[n - 1] && !plan.slides[n - 1]!.outro).sort((a, b) => a - b);
        await save({ ...gate, status: "check", todo: undefined, scope });
        return { requeue: true as const };
      }
      // The title slide is fixed by code, everything else by the editor.
      const editable = todo.filter(n => { const slide = plan.slides[n - 1]; return slide && !slide.cover && !slide.outro; });
      const base = todo.includes(1) && plan.slides[0]?.cover ? fixCover(plan, deck.title, generated.course) : plan;
      // The slides fixed once already come first: the other company's model tries them, the first one is stuck.
      const tried = (n: number) => gate.tries?.[n] ?? 0;
      const order = [...editable].sort((a, b) => Number(tried(b) > 0) - Number(tried(a) > 0) || a - b);
      const numbers = order.slice(0, DECK_PART_SLIDES).filter(n => (tried(n) > 0) === (tried(order[0]!) > 0)), rest = editable.filter(n => !numbers.includes(n));
      const edited = numbers.length ? await editSlides(family, id, deck, base, gate, numbers, reserve || tried(numbers[0]!) > 0) : base;
      const tries = { ...gate.tries, ...Object.fromEntries((numbers.length ? [...numbers, ...todo.filter(n => !editable.includes(n))] : todo).map(n => [n, tried(n) + 1])) };
      const scope = [...new Set((gate.fixing ?? []).map(issue => issue.slide))].filter(n => { const slide = plan.slides[n - 1]; return slide && !slide.outro; }).sort((a, b) => a - b);
      if (early) await save(rest.length ? { ...gate, todo: rest } : { ...gate, status: "check", todo: undefined, fixing: undefined }, edited);
      else await save(rest.length ? { ...gate, tries, todo: rest } : { ...gate, status: "check", tries, todo: undefined, scope }, edited);
      return { requeue: true as const };
    }
    // D-237: a news issue is checked by its own fact check against the news material; here only its pictures are.
    if (gate.status === "check" && generated.course?.news) { await save({ ...gate, status: "pictures" }); return { requeue: true as const }; }
    // The facts come first: every statement gets its source, and the reviewer then knows what is wrong with them.
    if (gate.status === "check" && !gate.scope?.length && !facts?.done && !single) {
      const material = (await sources(family, generated)).lesson;
      await save({ ...gate, facts: await factStep(family, id, deck, plan, material, reserve) });
      return { requeue: true as const };
    }
    const pictures = gate.status === "pictures";
    const flex = !deck.retry?.failures;
    if (pictures) {
      const round = pictureRound(plan, gate.round + 1, !gate.pictureRounds);
      const next = withRound({ ...gate, fixing: undefined, todo: undefined, scope: undefined }, round);
      const wrong = criticalOf(round.issues).map(issue => ({ ...issue, where: "picture" as const }));
      const bad = new Set(wrong.map(issue => issue.slide)), pictureRounds = (gate.pictureRounds ?? 0) + 1;
      // Another order did not help either: the picture leaves the slide, and the editor only frees the words from it.
      const drop = pictureRounds > GATE_PICTURE_ROUNDS || gate.round >= GATE_MAX_ROUNDS;
      const judged: Plan = { slides: plan.slides.map((slide, i) => bad.has(i + 1) ? (drop ? withoutPicture(slide) : slide) : hasCheckedPicture(slide) && slide.seen ? { ...slide, pictureOk: true } : slide) };
      await save(wrong.length ? startFix({ ...next, pictureRounds, tries: freshTries(gate, bad) }, wrong) : next, judged);
      return { requeue: true as const };
    }
    const checked = gate.scope?.length ? await recheckSlides(family, id, deck, plan, gate, reserve)
      // A repair starts from the remarks the parent saw or ticked; the thorough reading adds what they missed.
      : { round: await reviewSlides({ family, id, deck, plan, known: gate.round === 0 ? [...(gate.repair ? gate.fixing ?? [] : []), ...(facts?.issues ?? [])] : undefined, fixed: gate.round === 0 ? gate.early : undefined, round: gate.round + 1, reserve, flex, search: gate.round === 0 && (single || !!gate.repair), single, read: gate.read ?? {} }), unsolved: [], together: [] };
    const counted = { ...gate, round: gate.round + 1, read: undefined, early: undefined, fixing: undefined, todo: undefined, scope: undefined };
    const decision = afterCheck(counted, checked.round, plan, checked.unsolved, checked.together);
    if (decision.action === "hold") { await hold(family, id, deck, withRound(counted, checked.round)); return; }
    const dropped: Plan = decision.dropPictures.length ? { slides: plan.slides.map((slide, i) => decision.dropPictures.includes(i + 1) ? withoutPicture(slide) : slide) } : plan;
    const after = cutSlides(dropped, { ...counted, tries: freshTries(gate, new Set(decision.dropPictures)) }, decision.issues, decision.cut);
    const next = withRound(after.gate, { ...checked.round, issues: after.issues });
    const fix = cutSlides(dropped, counted, decision.fix, decision.cut).issues;
    await save(decision.action === "fix" ? startFix(next, fix) : { ...next, status: "pictures" }, after.plan === plan ? undefined : after.plan);
  } catch (error) {
    if (error instanceof PartlyRead) { await save({ ...gate, read: error.parts }); return { requeue: true as const }; }
    const switchable = error instanceof AiNotConfiguredError || error instanceof ProviderError;
    const transient = error instanceof ProviderError && error.retryable && !deck.retry?.failures;
    if (!switchable || transient || reserve || outOfFunds(error)) throw error;
    await updateDeck(family, id, deck, { retry: null, gate: { ...gate, fallback: [...(gate.fallback ?? []), role] } });
  }
  return { requeue: true as const };
}

/** A fingerprint of everything on the slides, to see whether a repair changed anything at all. */
export const planKey = (plan: Pick<Plan, "slides">) => createHash("sha256").update(JSON.stringify(plan.slides.map(slide => [slideOnScreen({ ...slide, seen: undefined }), slide.narration, slide.visual?.path ?? ""]))).digest("hex").slice(0, 24);

/** Every finished slide as the check saw it. A picture slide takes its layout in turn after the picture
 * slides before it (pictureLayout), so a change in one of those makes it a new page too. */
export const slideKeys = (slides: LessonSlide[]) => {
  const pictured: LessonSlide[] = [];
  return slides.map(slide => {
    if (!slide.visual || slide.visual.kind === "none") return planKey({ slides: [slide] });
    pictured.push(slide);
    return planKey({ slides: pictured });
  });
};

/** Text and pictures are accepted: the lesson may be laid out and voiced. A repair that changed nothing
 * costs no new files or voice: the ready lesson simply comes back with a clean check. */
export async function finishGate(family: string, id: string, deck: NarratedDeck) {
  const gate = deck.gate!, plan = deck.generated!.plan!;
  if (gate.repair) await removeDeckWork(family, id);
  const passed: ReleaseGate = { ...gate, status: "passed", hash: narrationHash(plan.slides) };
  if (gate.repair && gate.untouched === planKey(plan)) {
    const backup = await loadDeckBackup(family, id);
    if (backup) {
      const { revision: _revision, ...saved } = backup;
      await updateDeck(family, id, deck, { ...saved, retry: null, gate: { ...passed, hash: narrationHash(backup.slides) } });
      await removeDeckBackup(family, id);
      return;
    }
  }
  await updateDeck(family, id, deck, { retry: null, gate: passed });
  return { requeue: true as const };
}
