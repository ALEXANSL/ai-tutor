import "server-only";
import { createHash } from "node:crypto";
import { coverNarration } from "@/lib/deck-opening";
import type { DeckCourse, NarratedDeck } from "@/lib/narrated-deck";
import { NO_EXAMPLE, outlineSchema, type LessonSlide, type LessonSlidePlan } from "@/lib/lesson-slide-plan";
import { mathOutlineSchema } from "@/lib/math-deck";
import { briefForAuthor, DEFAULT_QUALITY_SETTINGS } from "@/lib/quality";
import {
  GATE_PICTURE_ROUNDS, afterCheck, criticalOf, gateIssues, gateReviewSchema, heldText, lastRound, narrationHash, startFix, withRound,
  type GateIssue, type GateRound, type ReleaseGate,
} from "@/lib/release-gate";
import { hasServiceText, onlyCuts } from "@/lib/service-text";
import { slideOnScreen } from "@/lib/slide-screen";
import { AiNotConfiguredError, ProviderError } from "@/server/ai/types";
import { forFamily } from "@/server/db/family-scope";
import { promptSection } from "@/server/prompt-sections";
import { REVIEW_SEARCHES } from "@/server/quality/review";
import { ownerRules, qualitySettings } from "@/server/quality/rules";
import { loadDeckBackup, removeDeckBackup } from "./backup";
import { IMAGE_RULES } from "./image-rules";
import { lessonSlideSource } from "./lesson-content";
import { checkAnswers } from "./math/check-answers";
import { solutionFixes } from "./math/solution-check";
import { updateDeck } from "./store";
import { DECK_PART_SLIDES, callDeckTeam, courseTeamAddendum, deckPromptSection, finalPlan, mathTeamAddendum, subjectTeamAddendum, ukrainianTextFixes } from "./team";

/**
 * D-265: the release gate at work (rules in lib/release-gate.ts). One model call per background step:
 * the reviewer reads the final slides, the editor rewrites the slides it named, the reviewer reads them
 * again, until no critical remark is left. The same reviewer then judges the finished pictures. Only
 * after that does the lesson get its files and its voice.
 */
type Generated = NonNullable<NarratedDeck["generated"]>;
type Plan = LessonSlidePlan;

export const LOOKED_KINDS: ReadonlySet<string> = new Set(["ai", "photo", "diagram"]);
/** Pictures the vision check looks at: generated or found ones (maps and the author's own screenshots are exact). */
export const hasCheckedPicture = (slide: LessonSlide) => !!slide.visual?.path && LOOKED_KINDS.has(slide.visual.kind) && !slide.figure;

async function subjectName(family: string, subjectId: string) {
  if (!subjectId) return null;
  try { return (await forFamily(family).select("subjects", "name_uk").eq("id", subjectId).maybeSingle<{ name_uk: string }>()).data?.name_uk?.trim() || null; }
  catch { return null; }
}

async function gateSystem(family: string, deck: NarratedDeck, role: "review" | "editor", section: string) {
  const course = deck.generated?.course, math = deck.generated?.math;
  const charter = course?.news ? promptSection("deck_course.md", "charter_news") : course?.audience === "adult" ? promptSection("deck_course.md", "charter_adult") : deckPromptSection("charter");
  const rules = await ownerRules(family, [course?.audience === "adult" ? "adult_course" : "lesson"]);
  return [charter, deckPromptSection(section), `Правила зображень:\n${IMAGE_RULES}`, ...(role === "editor" ? [deckPromptSection("speech")] : []), rules].join("\n\n")
    + (math ? mathTeamAddendum(role, math.format) : "")
    + (course?.audience === "adult" ? "" : subjectTeamAddendum(role, await subjectName(family, deck.subjectId)))
    + courseTeamAddendum(role, course)
    + (role === "review" ? "\n\nФормат відповіді — лише той, що описано в розділі «Фінальна перевірка перед випуском»: правила вище кажуть, що перевіряти, а не як відповідати." : "");
}

/** What code can check exactly: numbers, missing solutions, a foreign language, technical labels in the voice. */
export function codeIssues(plan: Pick<Plan, "slides">, generated: Pick<Generated, "math" | "course">): GateIssue[] {
  const slides = plan.slides;
  const last = slides.at(-1)?.outro ? slides.length - 1 : slides.length;
  const inside = (slide: number) => Math.max(slides[0]?.cover ? 2 : 1, Math.min(slide, last));
  const issue = (slide: number, where: GateIssue["where"], problem: string, fix: string): GateIssue => ({ slide: inside(slide), severity: "critical", where, problem, fix });
  return [
    ...(generated.math ? [...checkAnswers(slides), ...solutionFixes(slides, generated.math)].map(f => issue(f.slide, "screen", f.problem, f.fix)) : []),
    ...(generated.course?.language === "en" ? ukrainianTextFixes(slides).map(f => issue(f.slide, "narration", f.problem, f.fix)) : []),
    ...slides.flatMap((slide, i) => hasServiceText(slide.narration) ? [issue(i + 1, "narration", "Голос зачитує службовий напис («Текст на екрані», «Текст озвучення» або номер сторінки).", "Прибери службові написи й повтор того самого уривка.")] : []),
  ];
}

export interface GateCheckContext { family: string; id: string; deck: NarratedDeck; plan: Plan; stage: GateRound["stage"]; previous?: GateIssue[]; round: number; reserve?: boolean; flex?: boolean; search?: boolean }

/** One paid check of the slides exactly as the viewer sees them. */
export async function reviewSlides({ family, id, deck, plan, stage, previous, round, reserve = false, flex = true, search = false }: GateCheckContext): Promise<GateRound> {
  const generated = deck.generated!;
  const pictures = stage === "pictures";
  const slides = plan.slides.flatMap((slide, i) => pictures && !(hasCheckedPicture(slide) && slide.seen && !slide.pictureOk) ? []
    : [{ slide: i + 1, ...slideOnScreen(slide), narration: slide.narration, ...(pictures && slide.doubt ? { doubt: slide.doubt } : {}) }]);
  const material = pictures ? "" : generated.source ?? (generated.href ? await lessonSlideSource(family, generated.href).catch(() => "") : "");
  const research = generated.team?.research;
  const settings = await qualitySettings(family).catch(() => DEFAULT_QUALITY_SETTINGS);
  const answer = await callDeckTeam(family, id, "review", reserve, {
    system: await gateSystem(family, deck, "review", "final_gate"),
    prompt: JSON.stringify({
      stage, round, title: deck.title, total: plan.slides.length, slides,
      ...(previous?.length ? { previousIssues: previous } : {}),
      ...(pictures ? {} : { lesson: material.slice(0, 60_000), factSheet: generated.team?.factSheet ?? null, research: research && !("skipped" in research) ? briefForAuthor(research) : null }),
    }),
    schema: gateReviewSchema,
  }, search && settings.research ? REVIEW_SEARCHES : 0, flex);
  const shown = new Set(slides.map(s => s.slide));
  const own = pictures ? answer.result.issues.filter(issue => shown.has(Math.round(issue.slide))) : answer.result.issues;
  return {
    round, stage, issues: gateIssues({ issues: own }, plan, pictures ? [] : codeIssues(plan, generated)),
    summary: answer.result.summary.trim().slice(0, 700), scores: answer.result.scores, model: answer.model, at: new Date().toISOString(),
  };
}

const EMPTY_SKETCH = { svg: "", labels: [] };
/** The slide in the shape the editor reads and returns. */
function draftOf(slide: LessonSlide, math: boolean) {
  const base = { heading: slide.heading, takeaway: slide.takeaway, caption: slide.caption, visualType: slide.visualType ?? "none", places: slide.places ?? [],
    photoQuery: slide.photoQuery ?? "", imagePrompt: slide.imagePrompt ?? "", diagram: slide.diagram ?? { layout: "cards" as const, items: [] }, narration: slide.narration };
  return math ? { ...base, board: slide.board ?? [], figure: slide.figure ?? "", sketch: slide.sketch ?? EMPTY_SKETCH } : { ...base, example: slide.example ?? NO_EXAMPLE };
}

const visualKey = (slide: LessonSlide) => JSON.stringify([slide.visualType, slide.places ?? [], slide.photoQuery ?? "", slide.imagePrompt ?? "", slide.diagram ?? null, slide.figure ?? "", slide.example?.kind ?? "none"]);

/**
 * Puts the editor's slides into the plan. A picture nobody complained about stays (and is not paid for
 * again); a rejected picture must get another request, otherwise it is taken off the slide. The author's
 * text of a literary work may only be cut, never rewritten.
 */
export function applyEdits(plan: Plan, edits: { number: number; slide: unknown }[], issues: GateIssue[], generated: Pick<Generated, "math" | "course">, title: string, removePictures = false): Plan {
  const slides = [...plan.slides];
  for (const { number, slide } of edits) {
    const old = slides[number - 1];
    if (!old || old.cover || old.outro) continue;
    const next = finalPlan(title, [slide], {}, generated.math, generated.course).slides[1]!;
    if (old.reading) {
      next.reading = true;
      next.narration = onlyCuts(old.narration, next.narration) ? next.narration : old.narration;
    }
    const wrongPicture = issues.some(issue => issue.slide === number && issue.where === "picture");
    const { looked: _looked, seen: _seen, doubt: _doubt, pictureOk: _ok, ...clean } = next;
    if (removePictures && wrongPicture && old.visual?.path) {
      slides[number - 1] = { ...clean, visualType: "none", places: [], photoQuery: "", imagePrompt: "", visual: { kind: "none" }, pictureOff: true, ...(clean.diagram?.items.length ? { visualType: "diagram", visual: { kind: "diagram" } } : {}) };
      continue;
    }
    const sameRequest = visualKey(next) === visualKey(old);
    const sameWords = next.narration === old.narration && next.caption === old.caption && next.heading === old.heading && next.takeaway === old.takeaway;
    if (sameRequest && old.visual) {
      // The editor kept the picture and changed the words (or the board): the picture is judged again with them.
      slides[number - 1] = { ...clean, visual: next.visual ?? old.visual, ...(old.pictureOff ? { pictureOff: true } : {}), ...(old.looked ? { looked: old.looked } : {}), ...(old.seen ? { seen: old.seen } : {}), ...(sameWords && old.pictureOk ? { pictureOk: true } : {}) };
      continue;
    }
    slides[number - 1] = clean;
  }
  return { slides };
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
  const removing = (gate.pictureRounds ?? 0) > GATE_PICTURE_ROUNDS;
  const request = {
    system: await gateSystem(family, deck, "editor", "gate_editor"),
    prompt: JSON.stringify({
      title: deck.title, attempt: gate.round, slideNumbers: numbers, issues,
      ...(removing ? { picturesRemoved: "Картинку на слайдах із зауваженням where=picture прибрано: перепиши голос і підписи так, щоб вони на неї не посилалися." } : {}),
      slides: numbers.map(n => { const slide = plan.slides[n - 1]!; return { ...draftOf(slide, math), ...(slide.reading ? { reading: true } : {}), ...(slide.seen ? { pictureShows: slide.seen } : {}) }; }),
      neighbours: near.map(n => ({ slide: n, heading: plan.slides[n - 1]!.heading, narration: plan.slides[n - 1]!.narration })),
      ...(generated.course?.media?.length ? { ownMedia: generated.course.media.map((item, i) => ({ key: `own-${i + 1}`, caption: item.caption })) } : {}),
      factSheet: generated.team?.factSheet ?? null,
    }),
  };
  const flex = !deck.retry?.failures;
  const answer = math ? await callDeckTeam(family, id, "editor", reserve, { ...request, schema: mathOutlineSchema }, 0, flex) : await callDeckTeam(family, id, "editor", reserve, { ...request, schema: outlineSchema }, 0, flex);
  const slides = answer.result.slides;
  if (slides.length !== numbers.length || slides.some(s => !s.heading.trim() || !s.narration.trim())) throw new Error("ШІ повернув неповний план презентації.");
  return applyEdits(plan, numbers.map((number, i) => ({ number, slide: slides[i] })), issues, generated, deck.title, removing);
}

/** Nothing is released: a repaired lesson gets its old version back, a new one waits with its remarks. */
async function hold(family: string, id: string, deck: NarratedDeck, gate: ReleaseGate) {
  const held: ReleaseGate = { ...gate, status: "held", todo: undefined, fixing: undefined };
  const backup = gate.repair ? await loadDeckBackup(family, id) : undefined;
  if (backup) {
    const { revision: _revision, ...saved } = backup;
    await updateDeck(family, id, deck, { ...saved, retry: null, gate: { ...held, hash: narrationHash(backup.slides) } });
    await removeDeckBackup(family, id);
    return;
  }
  await updateDeck(family, id, deck, { state: "error", retry: null, error: heldText(held), gate: held });
}

/** True while the lesson must not get its files, voice or video yet and the gate has a step to make. */
export const gateDue = (deck: NarratedDeck) => !!deck.generated?.plan && (deck.gate?.status === "check" || deck.gate?.status === "fix");

/** Pictures are ready and looked at, but the reviewer has not judged some of them yet. */
export const picturesDue = (deck: NarratedDeck) => deck.gate?.status === "pictures" && !!deck.generated?.plan
  && deck.generated.plan.slides.some(slide => hasCheckedPicture(slide) && !!slide.seen && !slide.pictureOk);

export async function runGateStep(family: string, id: string, deck: NarratedDeck) {
  const generated = deck.generated!, plan = generated.plan!, gate = deck.gate!;
  const role = gate.status === "fix" ? "editor" as const : "review" as const;
  const reserve = !!gate.fallback?.includes(role);
  const save = (next: ReleaseGate, nextPlan?: Plan) => updateDeck(family, id, deck, { retry: null, gate: next, ...(nextPlan ? { generated: { ...generated, plan: nextPlan } } : {}) });
  try {
    if (gate.status === "fix") {
      const todo = gate.todo ?? [];
      // The title slide is fixed by code, everything else by the editor.
      const editable = todo.filter(n => { const slide = plan.slides[n - 1]; return slide && !slide.cover && !slide.outro; });
      const base = todo.includes(1) && plan.slides[0]?.cover ? fixCover(plan, deck.title, generated.course) : plan;
      if (!editable.length && base === plan && criticalOf(gate.fixing ?? []).length) { await hold(family, id, deck, gate); return; }
      const numbers = editable.slice(0, DECK_PART_SLIDES), rest = editable.slice(DECK_PART_SLIDES);
      // From the third attempt the other company's model tries: the first one is stuck on this remark.
      const other = gate.round >= 3 && gate.round % 2 === 1;
      const edited = numbers.length ? await editSlides(family, id, deck, base, gate, numbers, reserve || other) : base;
      await save(rest.length ? { ...gate, todo: rest } : { ...gate, status: "check", todo: undefined }, edited);
      return { requeue: true as const };
    }
    // D-237: a news issue is checked by its own fact check against the news material; here only its pictures are.
    if (gate.status === "check" && generated.course?.news) { await save({ ...gate, status: "pictures" }); return { requeue: true as const }; }
    const pictures = gate.status === "pictures";
    const previous = pictures ? undefined : gate.fixing ?? lastRound(gate)?.issues;
    const round = await reviewSlides({ family, id, deck, plan, stage: pictures ? "pictures" : "text", previous, round: gate.round + 1, reserve, flex: !deck.retry?.failures, search: !pictures && gate.round === 0 && !!gate.repair });
    const next = withRound({ ...gate, round: gate.round + (pictures ? 0 : 1), fixing: undefined, todo: undefined }, round);
    if (pictures) {
      const wrong = criticalOf(round.issues).map(issue => ({ ...issue, where: "picture" as const }));
      const bad = new Set(wrong.map(issue => issue.slide));
      const judged: Plan = { slides: plan.slides.map((slide, i) => hasCheckedPicture(slide) && slide.seen && !bad.has(i + 1) ? { ...slide, pictureOk: true } : slide) };
      await save(wrong.length ? startFix({ ...next, pictureRounds: (gate.pictureRounds ?? 0) + 1 }, wrong) : next, judged);
      return { requeue: true as const };
    }
    const action = afterCheck(next, round);
    if (action === "hold") { await hold(family, id, deck, next); return; }
    await save(action === "pass" ? { ...next, status: "pictures" } : action === "fix" ? startFix(next, round.issues) : { ...next, status: "check" });
  } catch (error) {
    const switchable = error instanceof AiNotConfiguredError || error instanceof ProviderError;
    const transient = error instanceof ProviderError && error.retryable && !deck.retry?.failures;
    if (!switchable || transient || reserve) throw error;
    await updateDeck(family, id, deck, { retry: null, gate: { ...gate, fallback: [...(gate.fallback ?? []), role] } });
  }
  return { requeue: true as const };
}

/** A fingerprint of everything on the slides, to see whether a repair changed anything at all. */
export const planKey = (plan: Pick<Plan, "slides">) => createHash("sha256").update(JSON.stringify(plan.slides.map(slide => [slideOnScreen({ ...slide, seen: undefined }), slide.narration, slide.visual?.path ?? ""]))).digest("hex").slice(0, 24);

/** Text and pictures are accepted: the lesson may be laid out and voiced. A repair that changed nothing
 * costs no new files or voice: the ready lesson simply comes back with a clean check. */
export async function finishGate(family: string, id: string, deck: NarratedDeck) {
  const gate = deck.gate!, plan = deck.generated!.plan!;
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
