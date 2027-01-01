import "server-only";
import { universalNarration, universalText, universalTitle } from "@/lib/universal-lesson";
import { wholeSentences } from "@/lib/dialogue-turns";
import { coverNarration, lessonPromise, outroSlide } from "@/lib/deck-opening";
import { promptSection } from "@/server/prompt-sections";
import { seededRoute, type Model } from "@/server/ai/seeded-route";
import type { z } from "zod";
import { callStructured, defaultRouterDeps, type ProviderAdapters } from "@/server/ai/router";
import { AiNotConfiguredError, ProviderError, type ModelRoute, type PromptContent } from "@/server/ai/types";
import { forFamily } from "@/server/db/family-scope";
import { geminiStudio } from "@/server/studio/gemini";
import { EXACT_LAYOUTS, NO_EXAMPLE, NO_MAP, NO_SKETCH, diagramNumber, editedOutlineSchema, outlineSchema, slideVisualsSchema, type LessonSlidePlan, type SlideDiagram, type SlideExample } from "@/lib/lesson-slide-plan";
import { editedMathOutlineSchema, mathOutlineSchema, mathScriptSchema, type MathDeckFormat } from "@/lib/math-deck";
import { checkAnswers, type MathCheckSlide } from "./math/check-answers";
import { cleanBoard, solutionFixes } from "./math/solution-check";
import { DIAGRAM_MAX, countedPartsFixes } from "@/lib/counted-parts";
import { missingSketchFixes, type MathDraftSlide } from "./math/visual-check";
import { FIGURES_MAX } from "@/lib/exact-figures";
import { hasDrawing, type Sketch } from "@/lib/lesson-slide-plan";
import { NO_QUIZ, cleanQuiz, quizFixes, settleQuizzes, type SlideQuiz } from "@/lib/slide-quiz";
import { pictureOrderFixes, promisedVisualFixes } from "@/lib/promised-visuals";
import { insertPlanned, missingTerms } from "@/lib/lesson-coverage";
import { asksForChart } from "@/lib/chart-picture";
import { cleanSketchSvg, sketchProblems } from "./math/sketch";
import {
  deckReviewSchema, factSheetSchema, needsEditing, nextTeamRole, planGapsSchema, reviewDueAfterEdit, scriptSchema, seriousReview, teachingBriefSchema, REVIEW_CRITERIA,
  type DeckReview, type DeckTeamRole, type DeckTeamState,
} from "@/lib/deck-team";
import type { DeckCourse, MathDeckInfo, NarratedDeck } from "@/lib/narrated-deck";
import { ownMediaKey } from "@/lib/course-media";
import { IMAGE_RULES } from "./image-rules";
import { subjectStyle } from "@/lib/subject-style";
import { lessonMaterial } from "./textbook";
import { updateDeck } from "./store";
import { HELD_PREFIX, newGate } from "@/lib/release-gate";
import { readableMaterial } from "@/lib/service-text";
import { DECK_MAX_SLIDES_WITH_READINGS, extractReadings, placeReadings, readingMarker, readingsForDeck } from "./readings";
import { briefForAuthor, DEFAULT_QUALITY_SETTINGS, type QualitySettings } from "@/lib/quality";
import { ownerRules, qualitySettings } from "@/server/quality/rules";
import { researchBrief } from "@/server/quality/research";
import { REVIEW_SEARCHES } from "@/server/quality/review";

export type { Model };
const OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
const GPT: Model = { provider: "openai", model: "gpt-5.4" };
const GEMINI: Model = { provider: "gemini", model: "gemini-3.1-flash-lite" };

/** ADR-052: who plays each role, the reserve model, and the output allowance. Seeded once per
 * family into `model_routes` (role `deck.<name>`); an edited row there wins. */
/** D-212: the long writers (council, teacher, editor) think before they answer, and thinking counts
 * towards the output allowance: 16000 cut Claude's JSON in half, and GPT needed 150–170 s for a
 * 10-slide part, right at the old 170 s limit. They get room to finish inside the worker's 300 s. */
export const DECK_TEAM_ROUTES: Record<DeckTeamRole, { primary: Model; fallback: Model; maxTokens: number; timeoutMs?: number }> = {
  analyst: { primary: GEMINI, fallback: GPT, maxTokens: 12000 },
  // D-175: runs through `quality.research` (server/quality/research.ts); this entry only completes the table.
  research: { primary: GPT, fallback: OPUS, maxTokens: 14000 },
  council: { primary: OPUS, fallback: GPT, maxTokens: 24000, timeoutMs: 250_000 },
  teacher: { primary: OPUS, fallback: GPT, maxTokens: 32000, timeoutMs: 250_000 },
  art: { primary: GPT, fallback: OPUS, maxTokens: 16000 },
  review: { primary: GPT, fallback: OPUS, maxTokens: 12000 },
  editor: { primary: OPUS, fallback: GPT, maxTokens: 32000, timeoutMs: 250_000 },
};
/** D-145/D-147: a full lesson is as long as its topic needs since D-268 (an adult course module up to ~28 minutes): short linked micro-slides. The teacher and the
 * editor write at most this many slides per call, so one call stays well inside the worker's time limit. */
export const DECK_PART_SLIDES = 8;
/** D-147: micro-slides of 15–30 seconds. D-269: the topic decides how many; this is only the technical guard. */
export const DECK_MAX_SLIDES = 80;
/** One call per background step; the worker has 300 s, so a step never waits for two models. */


export { promptSection };
export { seededRoute };

/** One `## name` section of prompts/deck_team.md (Alex edits the file as text). */
export function deckPromptSection(name: string) { return promptSection("deck_team.md", name); }

/** D-159: the maths rules of prompts/math_deck.md for a role of a maths module deck. */
export function mathTeamAddendum(role: DeckTeamRole, format: MathDeckFormat) {
  const parts = [promptSection("math_deck.md", "common")];
  if (role === "council" || role === "teacher" || role === "review" || role === "editor") parts.push(promptSection("math_deck.md", format));
  if (role === "council" || role === "teacher" || role === "editor") parts.push(promptSection("math_deck.md", "catalogue"));
  if (role === "teacher" || role === "art" || role === "review" || role === "editor") parts.push(promptSection("math_deck.md", "board"));
  if (role === "review" || role === "editor") parts.push(promptSection("math_deck.md", "review"));
  // D-180: the agreed lesson rules (theory, summary) and task rules (problems) from the maths brainstorm.
  const planners = role === "council" || role === "teacher" || role === "review" || role === "editor";
  if (planners && format === "theory") parts.push(promptSection("math_lesson_rules.md", "lesson"));
  if (planners && format === "problems") parts.push(promptSection("math_task_rules.md", "deck"));
  if ((role === "review" || role === "editor") && format === "theory") parts.push(promptSection("math_lesson_rules.md", "review"));
  return "\n\n" + parts.join("\n\n");
}

/** D-161: the team rules and the subject's style (prompts/subject_styles.md) for every role but the
 * analyst, so each subject has its own "agent-predmetnyk" without the parent explaining the style. */
export function subjectTeamAddendum(role: DeckTeamRole, subject: string | null | undefined) {
  if (role === "analyst") return "";
  const style = subjectStyle(subject);
  // D-268: the reviewer checks facts and assembly; advice on how to write is for those who write.
  if (role === "review") {
    const own = style ? promptSection("subject_styles.md", style).split("\n").filter(line => line.startsWith("- Рецензент")) : [];
    return own.length ? `\n\nПредмет уроку: ${subject}. Що перевірити саме в цьому предметі:\n${own.join("\n")}` : "";
  }
  const parts = [promptSection("subject_styles.md", "team")];
  if (style) parts.push(`Предмет уроку: ${subject}. Стиль предмета (виконуй частину своєї ролі):\n${promptSection("subject_styles.md", style)}`);
  return "\n\n" + parts.join("\n\n");
}

/** The charter plus the role's section of prompts/deck_team.md. */
export function deckTeamSystem(role: DeckTeamRole, course?: DeckCourse) {
  // D-222: an adult course module gets its own charter; the school charter (pupil, NUSh, readings) never reaches it.
  // D-237: a weekly news issue has its own charter (facts only from the checked material, lively presenter).
  const charter = course?.news ? promptSection("deck_course.md", "charter_news") : course?.audience === "adult" ? promptSection("deck_course.md", "charter_adult") : deckPromptSection("charter"), own = deckPromptSection(role);
  // D-267: the author is also the art director of his slides.
  const art = role === "teacher" ? `\n\n${deckPromptSection("art")}` : "";
  const pictures = role === "teacher" || role === "art" || role === "review" || role === "editor" ? `\n\nПравила зображень:\n${IMAGE_RULES}` : "";
  const ear = role === "teacher" || role === "editor" ? `\n\n${deckPromptSection("speech")}` : "";
  return `${charter}\n\n${own}${art}${pictures}${ear}`;
}

/** D-203: the rules of prompts/deck_course.md for a course module (stricter, less filler; adult,
 * English and the author's screenshots when set). They outrank the general charter where they differ. */
export function courseTeamAddendum(role: DeckTeamRole, course: DeckCourse | undefined) {
  if (!course || role === "analyst") return "";
  if (course.news) {
    const news = [promptSection("deck_course.md", "news")];
    if (role === "review" || role === "editor") news.push(promptSection("deck_course.md", "review_news"));
    return "\n\nПравила новинного випуску (мають перевагу над загальними правилами вище):\n" + news.join("\n\n");
  }
  const parts = [promptSection("deck_course.md", "course")];
  if (course.audience === "adult") parts.push(promptSection("deck_course.md", "adult"));
  if (course.language === "en") parts.push(promptSection("deck_course.md", "english"));
  if (course.media?.length && role !== "research") parts.push(promptSection("deck_course.md", "own_media"));
  if (role === "review" || role === "editor") parts.push(promptSection("deck_course.md", "review_course"));
  return "\n\nПравила модуля курсу (мають перевагу над загальними правилами вище):\n" + parts.join("\n\n");
}

/** The longest course material the writers get whole; a longer one (a book) reaches them through the fact sheet. */
const AUTHOR_MATERIAL_MAX = 40_000;
/** D-264: the plan names the author's prompts and templates («Запит 2»), so the writer and the editor of an
 * adult module must see their exact text; the fact sheet alone would make them retell a prompt from memory. */
export function authorMaterialNote(material: string, course: DeckCourse | undefined) {
  const text = material.trim();
  return course?.audience === "adult" && !course.news && text && text.length <= AUTHOR_MATERIAL_MAX ? { authorMaterial: text } : {};
}

/** D-203: the author's screenshots as the team sees them (key + what they show). */
export const ownMediaList = (course: DeckCourse | undefined) => (course?.media ?? []).map((item, index) => ({ key: ownMediaKey(index), caption: item.caption }));

async function teamRoute(familyId: string, role: DeckTeamRole): Promise<ModelRoute> {
  const plan = DECK_TEAM_ROUTES[role];
  return seededRoute(familyId, `deck.${role}`, plan, plan.timeoutMs);
}

/** The workshop's Gemini adapter answers with an envelope; a failed answer is a provider error here. */
const gemini: ProviderAdapters["structured"][string] = async req => {
  const { data, usage } = await geminiStudio(req);
  if (data.failure) throw new ProviderError(`gemini ${data.failure.code}`, "gemini", 200, true);
  return { data: data.result, usage };
};

/** D-253: the flex tier is slower; a step still ends inside the worker's 300 s. */
const FLEX_TIMEOUT_MS = 250_000;

/**
 * D-266: Claude writes and edits, GPT reviews. When one of them ran out of money, the other silently took
 * both parts and for three days a model checked its own lessons. A refused or broken call still goes to
 * the reserve; an empty account does not: the lesson waits, and its card names the account to top up.
 */
export const outOfFunds = (error: unknown) => error instanceof ProviderError && error.code === "quota";

/** Fail before any paid call when the configured routes cannot provide an independent reviewer/editor. */
export class DeckRoleConflictError extends Error {
  constructor(role: string) { super(`Неможливо незалежно виконати роль ${role}: налаштовані моделі збігаються з авторами або рецензентами.`); }
}
export const modelsToProviders = (models: readonly (string | undefined)[]) => [...new Set(models.flatMap(model => model?.includes("/") ? [model.split("/")[0]!] : []))];
export const rememberModel = (models: readonly string[] | undefined, model: string) => [...new Set([...(models ?? []), model])];

/** One role, one model: the route's primary, or its reserve after the primary failed (no
 * in-call fallback, so a step never runs two long calls inside one worker). */
export async function callDeckTeam<S extends z.ZodType>(
  familyId: string, deckId: string, role: DeckTeamRole, reserve: boolean,
  request: { system: string; prompt: PromptContent; schema: S },
  webSearches = 0,
  /** D-253: GPT on OpenAI's half-price flex tier; off for a retry, so a slow tier never costs two attempts. */
  flex = false,
  /** A step whose answer is longer than the role's usual one (the fact check lists every statement). */
  params: Partial<ModelRoute["params"]> = {},
  avoidProviders: readonly string[] = [],
) {
  const route = await teamRoute(familyId, role);
  const primary = { provider: route.primary_provider, model: route.primary_model };
  const fallback = route.fallback_provider && route.fallback_model ? { provider: route.fallback_provider, model: route.fallback_model } : undefined;
  // If the primary was excluded, the first request already used the independent reserve.
  const candidates = reserve ? (avoidProviders.includes(primary.provider) ? [] : [fallback ?? primary]) : [primary, ...(fallback ? [fallback] : [])];
  const pick = candidates.find(candidate => !avoidProviders.includes(candidate.provider));
  if (!pick) throw new DeckRoleConflictError(role);
  if (!["anthropic", "openai", "gemini"].includes(pick.provider)) throw new AiNotConfiguredError(`deck_team_provider_${pick.provider}`);
  const single: ModelRoute = { ...route, primary_provider: pick.provider, primary_model: pick.model, fallback_provider: null, fallback_model: null, escalation_provider: null, escalation_model: null,
    params: { ...route.params, ...params,
      // D-175: the reviewer may check doubtful facts on the web (OpenAI only; Claude as reserve reviews without it).
      ...(webSearches > 0 ? { web_search: { max_calls: webSearches } } : {}),
      ...(flex && pick.provider === "openai" ? { service_tier: "flex" as const, timeout_ms: Math.max(Number(route.params?.timeout_ms) || 0, FLEX_TIMEOUT_MS) } : {}) } };
  const answer = await callStructured(route.role, request, { familyId, ref: { table: "jobs", id: deckId } }, {
    ...defaultRouterDeps,
    loadRoute: async () => single,
    providers: { ...defaultRouterDeps.providers, structured: { ...defaultRouterDeps.providers.structured, gemini } },
  });
  return { result: request.schema.parse(answer.result) as z.infer<S>, model: `${answer.model.provider}/${answer.model.model}`, sources: answer.sources ?? [] };
}

type Generated = NonNullable<NarratedDeck["generated"]>;
type AuthorSlide = { heading: string; takeaway: string; screen: string; narration: string; visualType?: string; example?: SlideExample; board?: { note: string; tex: string }[]; figure?: string; sketch?: Sketch; quiz?: SlideQuiz };
const hasVisuals = (slide: object) => !!(slide as { visualType?: string }).visualType;

/** D-267: everything the program can tell about freshly written slides by itself, before anyone is paid to read them. */
export function authorFixes(slides: readonly object[], { math, english = false, complete = true, order = false }: { math?: MathDeckInfo; english?: boolean; complete?: boolean; /** D-268: a school lesson: every picture is ordered exactly. */ order?: boolean } = {}) {
  const list = slides as MathDraftSlide[];
  return [
    ...(math ? [...checkAnswers(list as MathCheckSlide[]), ...missingSketchFixes(list, math.format)] : []),
    ...countedPartsFixes(list), ...quizFixes(list, english, complete), ...promisedVisualFixes(list), ...(order ? pictureOrderFixes(list) : []),
    ...list.flatMap((slide, i) => { const wrong = sketchProblems(slide.sketch); return wrong ? [{ slide: i + 1, ...wrong }] : []; }),
    ...(list as { imagePrompt?: string; visualType?: string }[]).flatMap((slide, i) => slide.visualType !== "map" && asksForChart(slide.imagePrompt) ? [{ slide: i + 1, problem: "Діаграму, шкалу, таблицю чи карту замовлено малюнком ШІ.", fix: "Дай точний візуал, який малює програма (bars, scale, таблиця, map, sketch.figures), а в imagePrompt опиши предмет або залиш порожнім." }] : []),
    // A painted thermometer or ruler has no readable marks (pictures carry no text), and the finished slide is then refused.
    ...(list as { imagePrompt?: string; visualType?: string }[]).flatMap((slide, i) => slide.visualType === "illustration" && /thermometer|\bruler\b|термометр|лінійк/iu.test(slide.imagePrompt ?? "") ? [{ slide: i + 1, problem: "Прилад зі шкалою замовлено малюнком ШІ: поділок і чисел на ньому не буде.", fix: "Намалюй прилад точно через sketch.figures (thermometer, number_line), а imagePrompt залиш порожнім або опиши сцену без приладу; голос узгодь із тим, що на екрані." }] : []),
    ...(english ? ukrainianTextFixes([...list]) : []),
  ];
}

async function deckSubjectName(family: string, subjectId: string) {
  if (!subjectId) return null;
  const { data } = await forFamily(family).select("subjects", "name_uk").eq("id", subjectId).maybeSingle<{ name_uk: string }>();
  return data?.name_uk?.trim() || null;
}

/** Runs the next role of the team (ADR-052) and saves its answer; the last role saves the plan. */
export async function runDeckTeamStep(family: string, id: string, deck: NarratedDeck, generated: Generated) {
  const team: DeckTeamState = generated.team ?? {};
  const material = await lessonMaterial(family, generated);
  const math = generated.math;
  const figures = Object.entries(math?.figures ?? {}).map(([key, f]) => ({ key, alt: f.alt }));
  const course = generated.course;
  const ownMedia = ownMediaList(course);
  const base = { title: deck.title, wishes: generated.wishes, ...(figures.length ? { figures } : {}), ...(ownMedia.length ? { ownMedia } : {}) };
  const role: DeckTeamRole = nextTeamRole(team) ?? "editor";
  // D-175: Alex's rules (prompts/owner_rules.md + his own) go to every role that writes or judges.
  const settings: QualitySettings = await qualitySettings(family).catch(() => DEFAULT_QUALITY_SETTINGS);
  const rules = role === "analyst" || role === "research" ? "" : `\n\n${await ownerRules(family, [course?.audience === "adult" ? "adult_course" : "lesson"], settings)}`;
  const research = team.research && !("skipped" in team.research) ? team.research : null;
  const researchNote = research ? { research: briefForAuthor(research) } : {};
  const recheck = role === "review" && !!team.review && !!team.edited;
  const subject = role === "analyst" ? null : await deckSubjectName(family, deck.subjectId);
  const reserve = !!team.fallback?.includes(role);
  // D-253: `stable` is the part that repeats word for word in every call of this role (brief, facts,
  // research). It goes first with a cache breakpoint, so Claude bills the repeats at 5 % of the price.
  const call = <S extends z.ZodType>(prompt: object, schema: S, webSearches = 0, stable?: object) => {
    const revision = generated.revisionNotes ? { parentFeedback: generated.revisionNotes, previousOutline: generated.previousOutline } : {};
    return callDeckTeam(family, id, role, reserve, {
      system: deckTeamSystem(role, course) + rules + (math ? mathTeamAddendum(role, math.format) : "") + (course?.audience === "adult" ? "" : subjectTeamAddendum(role, subject)) + courseTeamAddendum(role, course) + "\nТекст на екрані має бути стислим: короткі заголовки, одна думка на слайд і короткі підписи до схем. Перевіряй довгі слова, рядки й підписи. Якщо надано parentFeedback, застосуй зауваження тата і використай попередні номери слайдів для орієнтації.",
      prompt: stable
        ? [{ type: "text", text: JSON.stringify({ ...stable, ...revision }), cache_control: { type: "ephemeral" } }, { type: "text", text: JSON.stringify(prompt) }]
        : JSON.stringify({ ...prompt, ...revision }),
      schema,
      // D-267: the council only plans; the one author after it thinks the slides through.
    }, webSearches, !deck.retry?.failures, role === "council" && team.single ? { effort: "medium" } : {});
  };
  const save = (patch: DeckTeamState, plan?: Generated["plan"]) =>
    updateDeck(family, id, deck, { retry: null, generated: { ...generated, team: { ...team, ...patch }, ...(plan ? { plan } : {}) },
      // D-265: the final reviewer reads the finished plan before any picture or voice is paid for.
      ...(plan ? { gate: newGate() } : {}) });
  try {
    if (role === "analyst") {
      const answer = await call({ ...base, lesson: material.slice(0, 120000) }, factSheetSchema);
      const readings = readingsForDeck(extractReadings(readableMaterial(material), answer.result.readings ?? []), course);
      // D-175: with research switched off the council follows at once (no extra step).
      await save({ factSheet: answer.result, readings, recheck: settings.recheck || !!course, ...(course ? { strict: true } : {}), since: new Date().toISOString(), ...(course?.news ? {} : { single: true }), ...(settings.research ? {} : { research: { skipped: "off" } }), models: { ...team.models, analyst: answer.model } });
    } else if (role === "research") {
      // D-175: never a hard stop — switched off or failed, the deck goes on with its own material.
      // D-237: a news issue tells only its checked material; a fresh search would bring unchecked facts.
      if (!settings.research || course?.news) {
        await save({ research: { skipped: "off" } });
      } else {
        const fs = team.factSheet!;
        const brief = await researchBrief(family, {
          kind: "lesson", title: deck.title, notes: generated.wishes ?? "", subject: subject ?? fs.subject,
          audience: course?.audience === "adult" ? `дорослі слухачі курсу${course.language === "en" ? " (англомовна версія для міжнародної аудиторії)" : ""}; модуль 20–28 хвилин, багато практики й реальних прикладів`
            : "учениця 11–12 років (урок також на YouTube для українських дітей за кордоном)",
          material: { topic: fs.topic, goals: fs.textbookGoals, keyFacts: fs.keyFacts.map(f => f.fact).slice(0, 40), terms: fs.terms.map(t => t.term), people: fs.people.map(p => p.name), places: fs.places.map(p => p.name), dates: fs.dates, doubts: fs.doubts },
          ref: { table: "jobs", id },
        }).catch((error: Error) => { console.error("deck research failed", error.message); return { skipped: "error" } as const; });
        await save({ research: brief, models: { ...team.models, ...("model" in brief ? { research: brief.model } : {}) } });
      }
    } else if (role === "council" && team.brief) {
      // D-268: the program found terms of the topic that no planned slide explains; the council adds them once.
      try {
        const answer = await call({ planGaps: { missing: team.gaps, slidePlan: team.brief.slidePlan.map((slide, i) => ({ slide: i + 1, ...slide })) } }, planGapsSchema);
        await save({ brief: { ...team.brief, slidePlan: insertPlanned(team.brief.slidePlan, answer.result.insert, DECK_MAX_SLIDES) }, gaps: undefined });
      } catch (error) {
        if (outOfFunds(error) || (!deck.retry?.failures && !reserve)) throw error;
        // The author still gets the whole fact sheet: a lesson never stops over this.
        console.warn("deck council: the plan stays without the extra slides");
        await save({ gaps: undefined });
      }
    } else if (role === "council") {
      const answer = await call({ ...base, factSheet: team.factSheet, ...researchNote, lesson: material.slice(0, 48_000) }, teachingBriefSchema);
      const gaps = team.single ? missingTerms(team.factSheet, answer.result.slidePlan) : [];
      await save({ brief: answer.result, ...(gaps.length ? { gaps } : {}), models: { ...team.models, council: answer.model } });
    } else if (role === "teacher") {
      const plan = team.brief?.slidePlan ?? [];
      if (team.single && course?.audience === "adult" && (!plan.length || plan.length > DECK_MAX_SLIDES)) {
        await updateDeck(family, id, deck, { state: "error", retry: null, error: `${HELD_PREFIX}: план модуля порожній або перевищує межу ${DECK_MAX_SLIDES} слайдів; потрібен повний план без обрізання.` });
        return;
      }
      const parts = team.scriptParts ?? [];
      // D-267: a part with something the program found wrong goes back to its author once, only those slides.
      const last = team.redo?.length ? parts.at(-1)! : undefined, earlier = last ? parts.slice(0, -1) : parts;
      const flat = earlier.flat(), from = flat.length, total = Math.max(plan.length, 1);
      const to = Math.min(total, from + DECK_PART_SLIDES);
      // D-159: the last boards go along, so a maths chain continues the same board line by line.
      const written = flat.map((s, i) => ({ slide: i + 1, heading: s.heading, takeaway: s.takeaway, screen: s.screen, ...(s.board && i >= flat.length - 2 ? { board: s.board } : {}), ...(i >= flat.length - 2 && (s as { quiz?: SlideQuiz }).quiz ? { quiz: (s as { quiz?: SlideQuiz }).quiz } : {}) }));
      const readings = readingsForDeck(team.readings ?? [], course).map((r, i) => ({ marker: readingMarker(i + 1), title: r.title, scene: r.scene, words: r.text.split(/\s+/).length, beginning: r.text.slice(0, 1500) }));
      const stable = { ...base, ...(math?.format === "problems" ? { workedExamples: material.split("## Теорія уроку")[0] } : {}), brief: team.brief, factSheet: team.factSheet, ...authorMaterialNote(material, course), ...researchNote, ...(readings.length ? { readings } : {}) };
      const wrong = last ? [...new Set(team.redo!.map(fix => fix.slide))].filter(n => last[n - from - 1]).sort((a, b) => a - b) : [];
      const prompt = last
        ? { correct: { slideNumbers: wrong, remarks: team.redo, slides: wrong.map(n => last[n - from - 1]), neighbours: last.map((s, i) => ({ slide: from + i + 1, heading: s.heading, narration: s.narration })).filter(s => !wrong.includes(s.slide)) } }
        : { part: { from: from + 1, to, total, slidePlan: plan.slice(from, to), previousSlides: written } };
      const result = math ? (await call(prompt, mathScriptSchema, 0, stable)) : (await call(prompt, scriptSchema, 0, stable));
      const fresh = (result.result.slides as AuthorSlide[]).map(s => ({ ...s, heading: s.heading.trim(), takeaway: s.takeaway.trim(), screen: s.screen.trim(), narration: s.narration.trim(),
        ...(math ? { board: cleanBoard(s.board), figure: math.figures?.[s.figure?.trim() ?? ""] ? s.figure!.trim() : "", sketch: cleanSketch(s.sketch) ?? NO_SKETCH } : { example: cleanExample(s.example) ?? NO_EXAMPLE }) }));
      const broken = fresh.some(s => !s.heading || !s.takeaway || !s.narration);
      if (team.single && course?.audience === "adult" && !last && (broken || fresh.length !== to - from)) {
        await updateDeck(family, id, deck, { state: "error", retry: null, error: `${HELD_PREFIX}: автор повернув ${fresh.length} слайдів замість ${to - from} або неповний текст. Готові частини збережено.` });
        return;
      }
      if (last && (broken || fresh.length !== wrong.length)) {
        // The reviewer still sees what is left; a second try of the same correction is not worth its price.
        console.warn("deck author: the corrected slides came back incomplete");
      } else if (!fresh.length || (!last && fresh.length > to - from + 2) || broken) throw new Error("ШІ повернув неповний план презентації.");
      const corrected = last ? broken || fresh.length !== wrong.length ? last : last.map((s, i) => { const at = wrong.indexOf(from + i + 1); return at < 0 ? s : fresh[at]!; }) : fresh;
      const english = course?.language === "en", before = flat.slice(-4);
      const slides = settleQuizzes([...before, ...corrected], english).slice(before.length) as typeof corrected;
      const next = [...earlier, slides], models = { ...team.models, teacher: result.model }, writerModels = rememberModel(team.writerModels, result.model);
      const done = to >= total || next.flat().length >= DECK_MAX_SLIDES;
      if (!last) {
        const redo = authorFixes([...flat, ...slides], { math, english, complete: done, order: !!team.single }).filter(fix => fix.slide > from);
        if (redo.length) { await save({ scriptParts: next, redo, models, writerModels }); return { requeue: true as const }; }
      }
      if (!done) { await save({ scriptParts: next, redo: undefined, models, writerModels }); return { requeue: true as const }; }
      // D-158: the passages of the work go in verbatim, in full, where the teacher put their markers.
      const placed = placeReadings(next.flat().slice(0, DECK_MAX_SLIDES), readingsForDeck(team.readings ?? [], course));
      const script = { slides: placed.slides.slice(0, DECK_MAX_SLIDES_WITH_READINGS) }, verbatim = placed.verbatim.slice(0, DECK_MAX_SLIDES_WITH_READINGS);
      // Every slide already has its picture ordered; only the pages of a long passage still need scenes of their own.
      const ordered = script.slides.every(hasVisuals);
      await save({ scriptParts: next, redo: undefined, script, verbatim, ...(ordered ? { draft: script } : {}), models, writerModels },
        ordered && team.single ? finalPlan(deck.title, script.slides, { ...team, script, verbatim }, math, course) : undefined);
    } else if (role === "art") {
      const slides = team.script!.slides, todo = slides.flatMap((s, i) => hasVisuals(s) ? [] : [i]);
      const answer = await call({ title: deck.title, imageIdeas: team.brief?.slidePlan.map(p => p.image), slides: todo.map(i => slides[i]), ...(ownMedia.length ? { ownMedia } : {}) }, slideVisualsSchema);
      const { visuals } = answer.result;
      if (visuals.length !== todo.length) throw new Error("ШІ повернув неповний опис ілюстрацій.");
      // The teacher's own drawing (maths) is never replaced by an empty one.
      const draft = slides.map((s, i) => { const at = todo.indexOf(i); return at < 0 ? s : { ...s, ...visuals[at]!, ...(hasDrawing((s as { sketch?: Sketch }).sketch) ? { sketch: (s as { sketch?: Sketch }).sketch! } : {}) }; });
      await save({ draft: { slides: draft }, models: { ...team.models, art: answer.model } }, team.single ? finalPlan(deck.title, draft, team, math, course) : undefined);
    } else if (role === "review") {
      const round = recheck ? (team.round ?? 1) + 1 : 1;
      // D-175: round 2 reviews the editor's slides; the reviewer may check facts on the web.
      const reviewed = (recheck ? team.editedParts!.flat() : team.draft!.slides) as MathDraftSlide[];
      const answer = await call({ title: deck.title, wishes: generated.wishes, lesson: material.slice(0, 80000), factSheet: team.factSheet, brief: team.brief, ...researchNote, slides: reviewed, ...verbatimNote(team), ...(ownMedia.length ? { ownMedia } : {}),
        ...(recheck ? { round, previousFixes: team.review!.fixes } : {}) }, deckReviewSchema, settings.research ? REVIEW_SEARCHES : 0);
      // D-159/D-180: every equality and comparison on a maths board and in the slide text is computed by code.
      // D-165: a maths deck that explains a quantity or a problem without a drawing goes back to the editor.
      const wrong = [...(math ? [...checkAnswers(reviewed as MathCheckSlide[]), ...missingSketchFixes(reviewed, math.format), ...solutionFixes(reviewed, math)] : []),
        ...countedPartsFixes(reviewed), ...(course?.language === "en" ? ukrainianTextFixes(reviewed) : [])];
      const review = wrong.length ? { ...answer.result, verdict: "revise" as const, fixes: [...answer.result.fixes, ...wrong] } : answer.result;
      const done = !needsEditing(review, team.strict);
      const rounds = [...(team.rounds ?? []), { round, verdict: review.verdict, scores: review.scores, summary: review.summary, fixes: review.fixes.length }];
      const models = { ...team.models, review: answer.model };
      if (!recheck) {
        await save({ review, rounds, models }, done ? finalPlan(deck.title, reviewed, team, math, course) : undefined);
      } else if (done) {
        await save({ review, rounds, round, forAlex: [], models }, finalPlan(deck.title, reviewed, team, math, course));
      } else {
        // The editor fixes this round's remarks on its own slides; what the last round found serious is shown to Alex.
        const last = !reviewDueAfterEdit({ ...team, review, round });
        const forAlex = last && (review.scores.facts <= 2 || ((team.maxRounds ?? 2) > 2 && seriousReview(review))) ? review.fixes : [];
        await save({ review, rounds, round, draft: { slides: reviewed }, editedParts: [], edited: false, forAlex, models });
      }
    } else {
      const all = team.draft!.slides;
      const done = team.editedParts ?? [];
      const from = done.flat().length;
      // D-253: only the slides the reviewer named are rewritten; the rest keep their text and cost nothing.
      const { to, numbers } = editorPart(team.review!, all.length, from, !!team.numbersFixed);
      const chunk = all.slice(from, to);
      let edited: unknown[] = chunk, model = team.models?.editor, writerModels = team.writerModels;
      if (numbers.length) {
        const review = { ...team.review, fixes: team.review!.fixes.filter(fix => numbers.includes(fix.slide)) };
        const prompt = { review, part: { slideNumbers: numbers, total: all.length }, slides: numbers.map(n => all[n - 1]), neighbours: neighbourSlides(all, numbers), ...verbatimNote(team, numbers) };
        const stable = { title: deck.title, brief: team.brief, factSheet: team.factSheet, ...authorMaterialNote(material, course) };
        const answer = math ? await call(prompt, editedMathOutlineSchema, 0, stable) : await call(prompt, editedOutlineSchema, 0, stable);
        const slides = answer.result.slides;
        if (slides.length !== numbers.length || slides.some(s => !s.heading.trim() || !s.takeaway.trim() || !s.narration.trim())) throw new Error("ШІ повернув неповний план презентації.");
        edited = chunk.map((slide, i) => { const at = numbers.indexOf(from + i + 1); return at < 0 ? slide : slides[at]; });
        model = answer.model;
        writerModels = rememberModel(writerModels, answer.model);
      }
      const next = [...done, edited];
      const finished = to >= all.length;
      // D-175: with the second review round due, the plan waits for it.
      const recheckDue = reviewDueAfterEdit(team);
      // D-180 check_answers: wrong numbers or missing solutions get one more editor pass before the plan
      // is final; what is still wrong after it keeps the video off YouTube (publish.ts).
      const remaining = math && finished && !recheckDue && !team.numbersFixed
        ? [...checkAnswers(next.flat() as MathCheckSlide[]), ...solutionFixes(next.flat() as MathDraftSlide[], math)] : [];
      if (remaining.length) {
        await save({ review: { ...team.review!, verdict: "revise", fixes: remaining }, draft: { slides: next.flat() }, editedParts: [], edited: false, numbersFixed: true,
          models: { ...team.models, ...(model ? { editor: model } : {}) }, writerModels });
        return { requeue: true as const };
      }
      await save({ editedParts: next, ...(finished ? { edited: true } : {}), models: { ...team.models, ...(model ? { editor: model } : {}) }, writerModels }, finished && !recheckDue ? finalPlan(deck.title, next.flat(), team, math, course) : undefined);
    }
  } catch (error) {
    // A refused or broken primary hands the role to its reserve model on the next step; a
    // temporary failure gets one ordinary retry first (ADR-052).
    const switchable = error instanceof AiNotConfiguredError || error instanceof ProviderError;
    const transient = error instanceof ProviderError && error.retryable && !(deck.retry?.failures);
    if (!switchable || transient || reserve || (role !== "analyst" && outOfFunds(error))) throw error;
    await updateDeck(family, id, deck, { retry: null, generated: { ...generated, team: { ...team, fallback: [...(team.fallback ?? []), role] } } });
  }
  return { requeue: true as const };
}

const CYRILLIC = /[А-Яа-яІіЇїЄєҐґ]/u;

/** D-237 (2026-12-19): an English course module once kept a whole Ukrainian narration on its opening
 * scene, read aloud by the English voice. Every slide of an English deck whose visible text or
 * narration has Ukrainian letters goes back to the editor with an explicit fix. */
export function ukrainianTextFixes(slides: unknown[]) {
  return slides.flatMap((raw, i) => {
    const slide = (raw ?? {}) as { heading?: string; takeaway?: string; narration?: string; caption?: string; example?: { source?: string; result?: string } | null; diagram?: { items?: { title?: string; note?: string }[] } | null };
    const parts = [slide.heading, slide.takeaway, slide.narration, slide.caption, slide.example?.source, slide.example?.result, ...(slide.diagram?.items ?? []).flatMap(item => [item.title, item.note])];
    return parts.some(part => part && CYRILLIC.test(part))
      ? [{ slide: i + 1, problem: "Ukrainian text in an English course module (heading, narration, caption, example or diagram).", fix: "Rewrite every Ukrainian part of this slide in natural English for an international audience; keep the meaning and the slide's role." }]
      : [];
  });
}

/**
 * D-253: the editor's next part, from slide index `from` up to `to`: at most DECK_PART_SLIDES slides to
 * rewrite (`numbers`, from 1), however far apart they are. A low score or "revise" without a single
 * fix on a real slide means the whole deck needs work, so then every slide is rewritten.
 */
export function editorPart(review: DeckReview, total: number, from: number, onlyFixes = false): { to: number; numbers: number[] } {
  const named = new Set(review.fixes.map(fix => fix.slide).filter(n => Number.isInteger(n) && n >= 1 && n <= total));
  const whole = !named.size && !onlyFixes && (review.verdict === "revise" || REVIEW_CRITERIA.some(key => review.scores[key] <= 3));
  const numbers: number[] = [];
  let to = from;
  for (; to < total; to++) {
    if (!whole && !named.has(to + 1)) continue;
    if (numbers.length === DECK_PART_SLIDES) break;
    numbers.push(to + 1);
  }
  return { to, numbers };
}

/** D-253: the slides right before and after the rewritten ones, for links between slides (read only). */
function neighbourSlides(all: unknown[], numbers: number[]) {
  const near = new Set(numbers.flatMap(n => [n - 1, n + 1]).filter(n => n >= 1 && n <= all.length && !numbers.includes(n)));
  return [...near].sort((a, b) => a - b).map(n => {
    const slide = all[n - 1] as { heading?: string; narration?: string };
    return { slide: n, heading: slide.heading ?? "", narration: slide.narration ?? "" };
  });
}

const NO_DIAGRAM = { layout: "cards" as const, items: [] };

/** D-158: tells the reviewer/editor which slides hold the author's verbatim text (numbers from 1). */
function verbatimNote(team: DeckTeamState, only?: number[]) {
  const slides = (team.verbatim ?? []).flatMap((flag, i) => flag && (!only || only.includes(i + 1)) ? [i + 1] : []);
  return slides.length ? { verbatimSlides: { slides, rule: "Ці слайди — дослівний текст твору: narration не змінюй і не скорочуй; можна змінювати лише heading, takeaway, caption і зображення." } } : {};
}

/** D-165: a drawing with shapes, or undefined. */
function cleanSketch(sketch: Sketch | undefined) {
  // Drawn from numbers: whatever pixels came along are not needed. A figure with a wrong number stays, so the check can name it.
  if (sketch?.figures?.length) return { svg: "", labels: [], figures: sketch.figures.slice(0, FIGURES_MAX) };
  if (!sketch?.svg.trim() || !cleanSketchSvg(sketch.svg)) return undefined;
  return { figures: [], svg: sketch.svg.slice(0, 20000), labels: sketch.labels.filter(l => l.text.trim()).slice(0, 10) };
}

/** D-159: board lines without empty rows, at most 6 on a slide (the newest ones). */
export { cleanBoard } from "./math/solution-check";

export function finalPlan(title: string, slides: unknown[], team: DeckTeamState = {}, math?: MathDeckInfo, course?: DeckCourse): LessonSlidePlan {
  // Drafts saved before D-147 have no diagram field.
  const withDefaults = slides.map(s => {
    const slide = { quiz: NO_QUIZ, diagram: NO_DIAGRAM, map: NO_MAP, sketch: NO_SKETCH, ...(math ? { board: [], figure: "" } : { example: NO_EXAMPLE }), ...(s as object) } as Record<string, unknown>;
    return { ...slide, quiz: slide.quiz ?? NO_QUIZ, map: slide.map ?? NO_MAP, sketch: { ...NO_SKETCH, ...(slide.sketch as Sketch | undefined ?? {}) } };
  });
  const parsed: { slides: (z.infer<typeof outlineSchema>["slides"][number] | z.infer<typeof mathOutlineSchema>["slides"][number] & { reading?: boolean })[] } =
    math ? mathOutlineSchema.parse({ slides: withDefaults }) : outlineSchema.parse({ slides: withDefaults });
  // D-158: whatever the editor returned, the author's text stays exactly as copied from the material.
  const verbatim = team.verbatim ?? [], script = team.script?.slides ?? [];
  // D-233: an adult course never reads the source book aloud, even from a script saved before D-222.
  parsed.slides = parsed.slides.map((s, i) => course?.audience !== "adult" && verbatim[i] && script[i] ? { ...s, narration: script[i]!.narration, reading: true } : s);
  // D-173: universal lessons; no "Урок 1.", § or page labels on any slide or in the voice.
  title = universalTitle(title);
  // D-176: the title slide promises what the child will learn; the last slide leads to the playlist.
  const promise = lessonPromise(team.brief);
  const cover: LessonSlidePlan["slides"][number] = {
    cover: true, heading: title, takeaway: "", caption: "", visualType: "none", visual: { kind: "none" },
    places: [], photoQuery: "", imagePrompt: "", diagram: NO_DIAGRAM, ...(promise.length ? { promise } : {}),
    narration: coverNarration(title, promise, course),
  };
  // D-268: the exact order stays with its picture, so the picture check knows what to look for.
  const wanted = (slide: LessonSlidePlan["slides"][number], i: number) => {
    const items = ((slides[i] as { mustShow?: unknown } | undefined)?.mustShow as string[] | undefined ?? []).map(item => item.trim().slice(0, 120)).filter(Boolean).slice(0, 5);
    return items.length && (slide.imagePrompt || slide.photoQuery) && slide.visualType !== "map" ? { ...slide, mustShow: items } : slide;
  };
  const slidesOut = parsed.slides.map(({ quiz: given, ...s }): LessonSlidePlan["slides"][number] => {
    // D-267: a question with options shows the question, the options and, when it helps, one picture or drawing.
    const quiz = cleanQuiz(given);
    if (quiz) {
      const drawing = cleanSketch(s.sketch), figure = "figure" in s ? math?.figures?.[s.figure as string] : undefined;
      const pictured = !drawing && !figure && (s.visualType === "photo" || s.visualType === "illustration");
      const { board: _board, example: _example, figure: _figure, ...rest } = s as typeof s & { board?: unknown; example?: unknown; figure?: string };
      return { ...rest, quiz: { ...quiz, options: quiz.options.map(option => universalText(option)) }, heading: universalText(s.heading), takeaway: universalText(s.takeaway), caption: universalText(s.caption), narration: universalNarration(cleanNarration(s.narration)),
        diagram: NO_DIAGRAM, places: [], map: undefined, sketch: figure ? undefined : drawing, photoQuery: pictured ? s.photoQuery : "", imagePrompt: pictured ? s.imagePrompt.trim() : "",
        ...(figure ? { figure: (s as { figure: string }).figure, visualType: "photo" as const, visual: { kind: "photo" as const, path: figure.path, credit: "Рисунок з підручника" } }
          : pictured ? { visualType: s.visualType } : { visualType: "none" as const, visual: { kind: "none" as const } }) };
    }
    if (math && "board" in s) {
      // D-159: a slide with a board is a notebook page; a textbook figure is its only picture.
      const m = s as typeof s & { board: { note: string; tex: string }[]; figure: string; sketch?: Sketch };
      const board = cleanBoard(m.board), figure = math.figures?.[m.figure], sketch = cleanSketch(m.sketch);
      // A scheme ordered together with a board used to vanish without a word while the voice said «подивись на схему».
      const scheme = board.length && !figure && !sketch ? cleanDiagram(m.diagram) : NO_DIAGRAM;
      if (board.length || figure || sketch) {
        return { ...s, board, sketch, heading: s.heading.trim(), takeaway: s.takeaway.trim(), narration: s.narration.trim(), caption: figure ? (figure.alt || s.caption).trim() : s.caption.trim(),
          diagram: scheme, places: [], map: undefined, photoQuery: "", imagePrompt: "",
          ...(figure ? { figure: m.figure, visualType: "photo" as const, visual: { kind: "photo" as const, path: figure.path, credit: "Рисунок з підручника" } } : { figure: undefined, visualType: "none" as const, visual: { kind: "none" as const } }) };
      }
    }
    const words = { heading: universalText(s.heading), takeaway: universalText(s.takeaway), caption: universalText(s.caption) };
    // D-265: an exact labelled drawing (layers, a cell, a cycle) is the slide's picture in any subject.
    const sketch = s.visualType === "map" || s.visualType === "photo" ? undefined : cleanSketch(s.sketch);
    if (sketch && !("example" in s && cleanExample(s.example as SlideExample))) {
      return { ...s, ...words, ...("example" in s ? { example: undefined } : {}), sketch: { ...sketch, labels: sketch.labels.map(l => ({ ...l, text: universalText(l.text) })), figures: sketch.figures.map(f => ({ ...f, title: universalText(f.title) })) }, diagram: NO_DIAGRAM, places: [], map: undefined, photoQuery: "", imagePrompt: "",
        narration: "reading" in s && s.reading ? s.narration.trim() : universalNarration(cleanNarration(s.narration)), visualType: "none" as const, visual: { kind: "none" as const } };
    }
    const diagram = s.visualType === "diagram" ? cleanDiagram(s.diagram) : NO_DIAGRAM;
    // A diagram without parts would be an empty slide: fall back to a picture of the scene.
    const visualType = s.visualType === "diagram" && !diagram.items.length ? (s.imagePrompt.trim() ? "illustration" as const : "none" as const) : s.visualType;
    const universalDiagram = { ...diagram, items: diagram.items.map(i => ({ title: universalText(i.title), note: universalText(i.note) })) };
    // D-195: a slide with a real example shows it (drawn by code, no paid picture).
    const example = "example" in s ? cleanExample(s.example as SlideExample) : undefined;
    // D-233: the author's screenshot (photoQuery «own:…») is kept beside the request, not dropped for it.
    const ownShot = /^own:/u.test((s as { photoQuery?: string }).photoQuery ?? "");
    if (example) return { ...s, example, visualType: ownShot ? "photo" as const : visualType, diagram: NO_DIAGRAM, heading: universalText(s.heading), takeaway: universalText(s.takeaway), narration: universalNarration(cleanNarration(s.narration)), imagePrompt: s.imagePrompt.trim(), caption: universalText(s.caption), places: [], map: undefined, sketch: undefined, ...(ownShot ? {} : { visual: { kind: "example" as const } }) };
    return { ...s, ...("example" in s ? { example: undefined } : {}), visualType, diagram: universalDiagram, heading: universalText(s.heading), takeaway: universalText(s.takeaway), narration: "reading" in s && s.reading ? s.narration.trim() : universalNarration(cleanNarration(s.narration)), imagePrompt: EXACT_LAYOUTS.has(diagram.layout) ? "" : s.imagePrompt.trim(), caption: universalText(s.caption), places: visualType === "map" ? s.places : [], map: visualType === "map" && (s.map.route || s.map.areas.length) ? s.map : undefined, sketch: undefined };
  });
  return { slides: [cover, ...settleQuizzes(slidesOut.map(wanted), course?.language === "en"), outroSlide(course)] };
}

/** A stage direction for the artist ("На картинці має бути зображена…") is not lesson text: the
 * voice would read it to the child (teen-development deck, 2026-12-08). Such sentences are dropped;
 * the narration stays as written if nothing else is left. */
const STAGE_DIRECTION = /(на (?:цій |цьому |цьому ж )?(?:картинці|зображенні|ілюстрації|слайді|екрані) (?:має|мають|повинн\S*|треба|потрібно) (?:бути|показати|зобразити|намалювати)|має бути зображен|imagePrompt|photoQuery|visualType|caption|takeaway|\bscreen\b)/iu;
export function cleanNarration(narration: string) {
  const text = narration.trim();
  const sentences = text.match(/[^.!?…]+(?:[.!?…]+|$)/gu) ?? [text];
  const kept = sentences.filter(s => !STAGE_DIRECTION.test(s));
  return kept.length && kept.length < sentences.length ? kept.join("").trim() : text;
}

/** Code-drawn graphics hold 2–6 short parts; longer text would not fit a tablet. D-265: a third side of a
 * comparison was cut off silently, and the voice went on about it: more than two sides become cards. A
 * chart or a scale without numbers becomes cards too. */
export function cleanDiagram(diagram: SlideDiagram): SlideDiagram {
  const filled = diagram.items.filter(i => i.title.trim());
  const layout = (diagram.layout === "compare" && filled.length > 2) || (EXACT_LAYOUTS.has(diagram.layout) && filled.some(i => diagramNumber(i.note) === undefined)) ? "cards" : diagram.layout;
  const max = DIAGRAM_MAX[layout];
  const items = diagram.items.map(i => ({ title: i.title.trim().slice(0, 48), note: i.note.trim().slice(0, 110) })).filter(i => i.title).slice(0, max);
  return { layout, items: items.length >= 2 ? items : [] };
}

/** D-195: code lines a tablet can read (up to 18 lines of up to 80 characters), a text example up
 * to 420 characters cut at a whole sentence; highlights must occur in the example. Undefined when the slide has none. */
export function cleanExample(example: SlideExample | undefined): SlideExample | undefined {
  if (!example || example.kind === "none") return undefined;
  const code = example.kind === "code";
  const source = code
    ? example.source.replace(/\r\n?/gu, "\n").replace(/\t/gu, "  ").split("\n").map(l => l.replace(/\s+$/u, "").slice(0, 80)).join("\n").replace(/^\n+|\n+$/gu, "").split("\n").slice(0, 18).join("\n")
    // Alex 2026-12-18: never cut mid-word («Далі — розкл»); dialogues need a little more room.
    : wholeSentences(example.source, 420);
  if (!source.trim()) return undefined;
  const highlight = [...new Set(example.highlight.map(h => code ? h.trim() : h.trim().replace(/\s+/gu, " ")).filter(h => h && source.includes(h)))].slice(0, 4);
  const language = example.language.trim().toLowerCase().slice(0, 20) || (code ? "text" : "");
  return { kind: example.kind, language, source, highlight, showResult: code && example.showResult,
    // D-265: the answer under a text example was cut mid-word («Games|Frisbe»); a table keeps whole rows.
    result: code ? example.result.trim().slice(0, 600) : wholeSentences(example.result, example.result.trim().includes("\n") ? 480 : 220) };
}
