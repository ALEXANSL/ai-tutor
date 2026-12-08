import "server-only";
import { universalNarration, universalText, universalTitle } from "@/lib/universal-lesson";
import { coverNarration, lessonPromise, outroSlide } from "@/lib/deck-opening";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { callStructured, defaultRouterDeps, type ProviderAdapters } from "@/server/ai/router";
import { AiNotConfiguredError, ProviderError, type ModelRoute } from "@/server/ai/types";
import { createServiceClient } from "@/server/supabase/clients";
import { forFamily } from "@/server/db/family-scope";
import { geminiStudio } from "@/server/studio/gemini";
import { outlineSchema, slideVisualsSchema, type LessonSlidePlan } from "@/lib/lesson-slide-plan";
import { mathOutlineSchema, mathScriptSchema, type MathDeckFormat } from "@/lib/math-deck";
import { boardArithmeticFixes } from "./math/arithmetic";
import { missingSketchFixes, type MathDraftSlide } from "./math/visual-check";
import { cleanSketchSvg } from "./math/sketch";
import type { Sketch } from "@/lib/lesson-slide-plan";
import {
  deckReviewSchema, factSheetSchema, needsEditing, scriptSchema, teachingBriefSchema, REVIEW_CRITERIA,
  type DeckTeamRole, type DeckTeamState,
} from "@/lib/deck-team";
import type { MathDeckInfo, NarratedDeck } from "@/lib/narrated-deck";
import { IMAGE_RULES } from "./image-rules";
import { subjectStyle } from "@/lib/subject-style";
import { lessonSlideSource } from "./lesson-content";
import { updateDeck } from "./store";
import { DECK_MAX_SLIDES_WITH_READINGS, extractReadings, placeReadings, readingMarker } from "./readings";

export type Model = { provider: "anthropic" | "openai" | "gemini"; model: string };
const OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
const GPT: Model = { provider: "openai", model: "gpt-5.4" };
const GEMINI: Model = { provider: "gemini", model: "gemini-3.1-flash-lite" };

/** ADR-052: who plays each role, the reserve model, and the output allowance. Seeded once per
 * family into `model_routes` (role `deck.<name>`); an edited row there wins. */
export const DECK_TEAM_ROUTES: Record<DeckTeamRole, { primary: Model; fallback: Model; maxTokens: number }> = {
  analyst: { primary: GEMINI, fallback: GPT, maxTokens: 12000 },
  council: { primary: OPUS, fallback: GPT, maxTokens: 16000 },
  teacher: { primary: OPUS, fallback: GPT, maxTokens: 16000 },
  art: { primary: GPT, fallback: OPUS, maxTokens: 16000 },
  review: { primary: GPT, fallback: OPUS, maxTokens: 12000 },
  editor: { primary: OPUS, fallback: GPT, maxTokens: 16000 },
};
/** D-145/D-147: a full lesson is 15–20 minutes of short linked micro-slides. The teacher and the
 * editor write it in parts of this many slides, so one call stays well inside the worker's time limit. */
export const DECK_PART_SLIDES = 10;
/** D-147: micro-slides of 15–30 seconds, so a 15–20 minute lesson has up to ~48 of them. */
export const DECK_MAX_SLIDES = 56;
/** One call per background step; the worker has 300 s, so a step never waits for two models. */
const TIMEOUT_MS = 170_000;
const PRICES = [
  { provider: "openai", model: "gpt-5.4", input_usd_per_mtok: 2.5, output_usd_per_mtok: 15, cache_read_usd_per_mtok: 0.25, notes: "GPT-5.4 <=272K tokens; docs/03." },
  { provider: "anthropic", model: "claude-opus-5-5", input_usd_per_mtok: 4, output_usd_per_mtok: 20, cache_read_usd_per_mtok: 0.2, notes: "docs/03 2.1" },
  { provider: "gemini", model: "gemini-3.1-flash-lite", input_usd_per_mtok: 0.25, output_usd_per_mtok: 1.5, notes: "Workshop source and design, docs/03." },
];

const sections: Record<string, Record<string, string>> = {};
export function promptSection(file: string, name: string) {
  sections[file] ??= Object.fromEntries(readFileSync(join(process.cwd(), "prompts", file), "utf8").split(/^## /m).slice(1).map(part => {
    const newline = part.indexOf("\n");
    return [part.slice(0, newline).trim(), part.slice(newline + 1).trim()];
  }));
  const own = sections[file]![name];
  if (!own) throw new Error(`prompts/${file} has no "${name}" section.`);
  return own;
}
/** One `## name` section of prompts/deck_team.md (Alex edits the file as text). */
export function deckPromptSection(name: string) { return promptSection("deck_team.md", name); }

/** D-159: the maths rules of prompts/math_deck.md for a role of a maths module deck. */
export function mathTeamAddendum(role: DeckTeamRole, format: MathDeckFormat) {
  const parts = [promptSection("math_deck.md", "common")];
  if (role === "council" || role === "teacher" || role === "review" || role === "editor") parts.push(promptSection("math_deck.md", format));
  if (role === "teacher" || role === "art" || role === "review" || role === "editor") parts.push(promptSection("math_deck.md", "board"));
  if (role === "review" || role === "editor") parts.push(promptSection("math_deck.md", "review"));
  return "\n\n" + parts.join("\n\n");
}

/** D-161: the team rules and the subject's style (prompts/subject_styles.md) for every role but the
 * analyst, so each subject has its own "agent-predmetnyk" without the parent explaining the style. */
export function subjectTeamAddendum(role: DeckTeamRole, subject: string | null | undefined) {
  if (role === "analyst") return "";
  const style = subjectStyle(subject);
  const parts = [promptSection("subject_styles.md", "team")];
  if (style) parts.push(`Предмет уроку: ${subject}. Стиль предмета (виконуй частину своєї ролі):\n${promptSection("subject_styles.md", style)}`);
  return "\n\n" + parts.join("\n\n");
}

/** The charter plus the role's section of prompts/deck_team.md. */
export function deckTeamSystem(role: DeckTeamRole) {
  const charter = deckPromptSection("charter"), own = deckPromptSection(role);
  const pictures = role === "teacher" || role === "art" || role === "review" || role === "editor" ? `\n\nПравила зображень:\n${IMAGE_RULES}` : "";
  const ear = role === "teacher" || role === "editor" ? `\n\n${deckPromptSection("speech")}` : "";
  return `${charter}\n\n${own}${pictures}${ear}`;
}

async function teamRoute(familyId: string, role: DeckTeamRole): Promise<ModelRoute> {
  return seededRoute(familyId, `deck.${role}`, DECK_TEAM_ROUTES[role]);
}

/** Seeds a family's route for `role` once (an edited `model_routes` row wins) and reads it back. */
export async function seededRoute(familyId: string, role: string, plan: { primary: Model; fallback: Model; maxTokens: number }, timeoutMs = TIMEOUT_MS): Promise<ModelRoute> {
  const db = createServiceClient();
  const prices = await db.from("model_prices").upsert(PRICES, { onConflict: "provider,model", ignoreDuplicates: true });
  if (prices.error) throw new AiNotConfiguredError("deck_team_price");
  const seeded = await db.from("model_routes").upsert({
    family_id: familyId, role,
    primary_provider: plan.primary.provider, primary_model: plan.primary.model,
    fallback_provider: plan.fallback.provider, fallback_model: plan.fallback.model,
    params: { max_tokens: plan.maxTokens, effort: "medium", timeout_ms: timeoutMs, budget_policy: "primary" },
  }, { onConflict: "family_id,role", ignoreDuplicates: true });
  if (seeded.error) throw new AiNotConfiguredError("deck_team_route");
  const { data, error } = await forFamily(familyId).select("model_routes", "*").eq("role", role).maybeSingle<ModelRoute>();
  if (error || !data) throw new AiNotConfiguredError("deck_team_route_read");
  // Rows seeded before D-145 hold smaller output limits; a longer deck needs at least the plan's.
  const maxTokens = Math.max(Number(data.params?.max_tokens) || 0, plan.maxTokens);
  return { ...data, params: { ...data.params, max_tokens: maxTokens } };
}

/** The workshop's Gemini adapter answers with an envelope; a failed answer is a provider error here. */
const gemini: ProviderAdapters["structured"][string] = async req => {
  const { data, usage } = await geminiStudio(req);
  if (data.failure) throw new ProviderError(`gemini ${data.failure.code}`, "gemini", 200, true);
  return { data: data.result, usage };
};

/** One role, one model: the route's primary, or its reserve after the primary failed (no
 * in-call fallback, so a step never runs two long calls inside one worker). */
export async function callDeckTeam<S extends z.ZodType>(
  familyId: string, deckId: string, role: DeckTeamRole, reserve: boolean,
  request: { system: string; prompt: string; schema: S },
) {
  const route = await teamRoute(familyId, role);
  const pick = reserve && route.fallback_provider && route.fallback_model
    ? { provider: route.fallback_provider, model: route.fallback_model }
    : { provider: route.primary_provider, model: route.primary_model };
  if (!["anthropic", "openai", "gemini"].includes(pick.provider)) throw new AiNotConfiguredError(`deck_team_provider_${pick.provider}`);
  const single: ModelRoute = { ...route, primary_provider: pick.provider, primary_model: pick.model, fallback_provider: null, fallback_model: null, escalation_provider: null, escalation_model: null };
  const answer = await callStructured(route.role, request, { familyId, ref: { table: "jobs", id: deckId } }, {
    ...defaultRouterDeps,
    loadRoute: async () => single,
    providers: { ...defaultRouterDeps.providers, structured: { ...defaultRouterDeps.providers.structured, gemini } },
  });
  return { result: request.schema.parse(answer.result) as z.infer<S>, model: `${answer.model.provider}/${answer.model.model}` };
}

type Generated = NonNullable<NarratedDeck["generated"]>;

async function deckSubjectName(family: string, subjectId: string) {
  if (!subjectId) return null;
  const { data } = await forFamily(family).select("subjects", "name_uk").eq("id", subjectId).maybeSingle<{ name_uk: string }>();
  return data?.name_uk?.trim() || null;
}

/** Runs the next role of the team (ADR-052) and saves its answer; the last role saves the plan. */
export async function runDeckTeamStep(family: string, id: string, deck: NarratedDeck, generated: Generated) {
  const team: DeckTeamState = generated.team ?? {};
  const material = generated.source ?? await lessonSlideSource(family, generated.href);
  const math = generated.math;
  const figures = Object.entries(math?.figures ?? {}).map(([key, f]) => ({ key, alt: f.alt }));
  const base = { title: deck.title, wishes: generated.wishes, ...(figures.length ? { figures } : {}) };
  const role: DeckTeamRole = !team.factSheet ? "analyst" : !team.brief ? "council" : !team.script ? "teacher" : !team.draft ? "art"
    : !team.review ? "review" : "editor";
  const subject = role === "analyst" ? null : await deckSubjectName(family, deck.subjectId);
  const reserve = !!team.fallback?.includes(role);
  const call = <S extends z.ZodType>(prompt: object, schema: S) => {
    const revision = generated.revisionNotes ? { parentFeedback: generated.revisionNotes, previousOutline: generated.previousOutline } : {};
    return callDeckTeam(family, id, role, reserve, {
      system: deckTeamSystem(role) + (math ? mathTeamAddendum(role, math.format) : "") + subjectTeamAddendum(role, subject) + "\nТекст на екрані має бути стислим: короткі заголовки, одна думка на слайд і короткі підписи до схем. Перевіряй довгі слова, рядки й підписи. Якщо надано parentFeedback, застосуй зауваження тата і використай попередні номери слайдів для орієнтації.",
      prompt: JSON.stringify({ ...prompt, ...revision }), schema,
    });
  };
  const save = (patch: DeckTeamState, plan?: Generated["plan"]) =>
    updateDeck(family, id, deck, { retry: null, generated: { ...generated, team: { ...team, ...patch }, ...(plan ? { plan } : {}) } });
  try {
    if (role === "analyst") {
      const answer = await call({ ...base, lesson: material.slice(0, 120000) }, factSheetSchema);
      const readings = extractReadings(material, answer.result.readings ?? []);
      await save({ factSheet: answer.result, readings, models: { ...team.models, analyst: answer.model } });
    } else if (role === "council") {
      const answer = await call({ ...base, factSheet: team.factSheet, lesson: material.slice(0, 24000) }, teachingBriefSchema);
      await save({ brief: answer.result, models: { ...team.models, council: answer.model } });
    } else if (role === "teacher") {
      const plan = team.brief?.slidePlan ?? [];
      const parts = team.scriptParts ?? [];
      const from = parts.flat().length, total = Math.max(plan.length, 1);
      const to = Math.min(total, from + DECK_PART_SLIDES);
      const flat = parts.flat();
      // D-159: the last boards go along, so a maths chain continues the same board line by line.
      const written = flat.map((s, i) => ({ slide: i + 1, heading: s.heading, takeaway: s.takeaway, screen: s.screen, ...(s.board && i >= flat.length - 2 ? { board: s.board } : {}) }));
      const readings = (team.readings ?? []).map((r, i) => ({ marker: readingMarker(i + 1), title: r.title, scene: r.scene, words: r.text.split(/\s+/).length, beginning: r.text.slice(0, 1500) }));
      const prompt = { ...base, brief: team.brief, factSheet: team.factSheet, ...(readings.length ? { readings } : {}), part: { from: from + 1, to, total, slidePlan: plan.slice(from, to), previousSlides: written } };
      const result = math ? (await call(prompt, mathScriptSchema)) : (await call(prompt, scriptSchema));
      const answer = { model: result.model, result: { slides: result.result.slides as { heading: string; takeaway: string; screen: string; narration: string; board?: { note: string; tex: string }[]; figure?: string; sketch?: Sketch }[] } };
      const slides = answer.result.slides.map(s => ({ heading: s.heading.trim(), takeaway: s.takeaway.trim(), screen: s.screen.trim(), narration: s.narration.trim(),
        ...(math ? { board: cleanBoard(s.board), figure: math.figures?.[s.figure?.trim() ?? ""] ? s.figure!.trim() : "", sketch: cleanSketch(s.sketch) } : {}) }));
      if (!slides.length || slides.length > to - from + 2 || slides.some(s => !s.heading || !s.takeaway || !s.narration)) throw new Error("ШІ повернув неповний план презентації.");
      const next = [...parts, slides];
      const done = to >= total || next.flat().length >= DECK_MAX_SLIDES;
      // D-158: the passages of the work go in verbatim, in full, where the teacher put their markers.
      const placed = done ? placeReadings(next.flat().slice(0, DECK_MAX_SLIDES), team.readings ?? []) : null;
      await save({ scriptParts: next, ...(placed ? { script: { slides: placed.slides.slice(0, DECK_MAX_SLIDES_WITH_READINGS) }, verbatim: placed.verbatim.slice(0, DECK_MAX_SLIDES_WITH_READINGS) } : {}), models: { ...team.models, teacher: answer.model } });
    } else if (role === "art") {
      const slides = team.script!.slides;
      const answer = await call({ title: deck.title, imageIdeas: team.brief?.slidePlan.map(p => p.image), slides }, slideVisualsSchema);
      const { visuals } = answer.result;
      if (visuals.length !== slides.length) throw new Error("ШІ повернув неповний опис ілюстрацій.");
      const draft = slides.map((s, i) => ({ ...s, ...visuals[i]! }));
      await save({ draft: { slides: draft }, models: { ...team.models, art: answer.model } });
    } else if (role === "review") {
      const answer = await call({ title: deck.title, lesson: material.slice(0, 80000), factSheet: team.factSheet, brief: team.brief, slides: team.draft!.slides, ...verbatimNote(team) }, deckReviewSchema);
      // D-159: every numeric equality on a maths board is also computed exactly by code.
      const mathSlides = team.draft!.slides as MathDraftSlide[];
      // D-165: a maths deck that explains a quantity or a problem without a drawing goes back to the editor.
      const wrong = math ? [...boardArithmeticFixes(mathSlides), ...missingSketchFixes(mathSlides, math.format)] : [];
      const review = wrong.length ? { ...answer.result, verdict: "revise" as const, fixes: [...answer.result.fixes, ...wrong] } : answer.result;
      const done = !needsEditing(review);
      await save({ review, models: { ...team.models, review: answer.model } }, done ? finalPlan(deck.title, team.draft!.slides, team, math) : undefined);
    } else {
      const all = team.draft!.slides;
      const done = team.editedParts ?? [];
      const from = done.flat().length, to = Math.min(all.length, from + DECK_PART_SLIDES);
      const chunk = all.slice(from, to);
      const fixes = team.review!.fixes.filter(fix => fix.slide > from && fix.slide <= to);
      const lowScores = REVIEW_CRITERIA.some(key => team.review!.scores[key] <= 3);
      let edited: unknown[] = chunk, model = team.models?.editor;
      // Slides without fixes keep their text when no criterion was scored low: no paid call.
      if (fixes.length || lowScores || team.review!.verdict === "revise" && !team.review!.fixes.length) {
        const prompt = { title: deck.title, brief: team.brief, factSheet: team.factSheet, review: { ...team.review, fixes }, part: { from: from + 1, to, total: all.length }, slides: chunk, ...verbatimNote(team, from, to) };
        const answer = math ? await call(prompt, mathOutlineSchema) : await call(prompt, outlineSchema);
        const slides = answer.result.slides;
        if (slides.length !== chunk.length || slides.some(s => !s.heading.trim() || !s.takeaway.trim() || !s.narration.trim())) throw new Error("ШІ повернув неповний план презентації.");
        edited = slides; model = answer.model;
      }
      const next = [...done, edited];
      const finished = to >= all.length;
      await save({ editedParts: next, ...(finished ? { edited: true } : {}), models: { ...team.models, ...(model ? { editor: model } : {}) } }, finished ? finalPlan(deck.title, next.flat(), team, math) : undefined);
    }
  } catch (error) {
    // A refused or broken primary hands the role to its reserve model on the next step; a
    // temporary failure gets one ordinary retry first (ADR-052).
    const switchable = error instanceof AiNotConfiguredError || error instanceof ProviderError;
    const transient = error instanceof ProviderError && error.retryable && !(deck.retry?.failures);
    if (!switchable || transient || reserve) throw error;
    await updateDeck(family, id, deck, { retry: null, generated: { ...generated, team: { ...team, fallback: [...(team.fallback ?? []), role] } } });
  }
  return { requeue: true as const };
}

const NO_DIAGRAM = { layout: "cards" as const, items: [] };

/** D-158: tells the reviewer/editor which slides hold the author's verbatim text (numbers from 1). */
function verbatimNote(team: DeckTeamState, from = 0, to = Infinity) {
  const slides = (team.verbatim ?? []).flatMap((flag, i) => flag && i >= from && i < to ? [i + 1] : []);
  return slides.length ? { verbatimSlides: { slides, rule: "Ці слайди — дослівний текст твору: narration не змінюй і не скорочуй; можна змінювати лише heading, takeaway, caption і зображення." } } : {};
}

/** D-165: a drawing with shapes, or undefined. */
function cleanSketch(sketch: Sketch | undefined) {
  if (!sketch?.svg.trim() || !cleanSketchSvg(sketch.svg)) return undefined;
  return { svg: sketch.svg.slice(0, 20000), labels: sketch.labels.filter(l => l.text.trim()).slice(0, 10) };
}

/** D-159: board lines without empty rows, at most 6 on a slide (the newest ones). */
export function cleanBoard(board: { note: string; tex: string }[] | undefined) {
  return (board ?? []).map(l => ({ note: l.note.trim().slice(0, 140), tex: l.tex.trim().replace(/^\$+|\$+$/gu, "").trim().slice(0, 220) })).filter(l => l.note || l.tex).slice(-6);
}

export function finalPlan(title: string, slides: unknown[], team: DeckTeamState = {}, math?: MathDeckInfo): LessonSlidePlan {
  // Drafts saved before D-147 have no diagram field.
  const withDefaults = slides.map(s => {
    const slide = { diagram: NO_DIAGRAM, ...(math ? { board: [], figure: "" } : {}), ...(s as object) } as Record<string, unknown>;
    return math ? { ...slide, sketch: slide.sketch ?? { svg: "", labels: [] } } : slide;
  });
  const parsed = math ? mathOutlineSchema.parse({ slides: withDefaults }) : outlineSchema.parse({ slides: withDefaults });
  // D-158: whatever the editor returned, the author's text stays exactly as copied from the material.
  const verbatim = team.verbatim ?? [], script = team.script?.slides ?? [];
  parsed.slides = parsed.slides.map((s, i) => verbatim[i] && script[i] ? { ...s, narration: script[i]!.narration, reading: true } : s);
  // D-173: universal lessons; no "Урок 1.", § or page labels on any slide or in the voice.
  title = universalTitle(title);
  // D-176: the title slide promises what the child will learn; the last slide leads to the playlist.
  const promise = lessonPromise(team.brief);
  const cover: LessonSlidePlan["slides"][number] = {
    cover: true, heading: title, takeaway: "", caption: "", visualType: "none", visual: { kind: "none" },
    places: [], photoQuery: "", imagePrompt: "", diagram: NO_DIAGRAM, ...(promise.length ? { promise } : {}),
    narration: coverNarration(title, promise),
  };
  return { slides: [cover, ...parsed.slides.map(s => {
    if (math && "board" in s) {
      // D-159: a slide with a board is a notebook page; a textbook figure is its only picture.
      const m = s as typeof s & { board: { note: string; tex: string }[]; figure: string; sketch?: Sketch };
      const board = cleanBoard(m.board), figure = math.figures?.[m.figure], sketch = cleanSketch(m.sketch);
      if (board.length || figure || sketch) {
        return { ...s, board, sketch, heading: s.heading.trim(), takeaway: s.takeaway.trim(), narration: s.narration.trim(), caption: figure ? (figure.alt || s.caption).trim() : s.caption.trim(),
          diagram: NO_DIAGRAM, places: [], photoQuery: "", imagePrompt: "",
          ...(figure ? { figure: m.figure, visualType: "photo" as const, visual: { kind: "photo" as const, path: figure.path, credit: "Рисунок з підручника" } } : { figure: undefined, visualType: "none" as const, visual: { kind: "none" as const } }) };
      }
    }
    const diagram = s.visualType === "diagram" ? cleanDiagram(s.diagram) : NO_DIAGRAM;
    // A diagram without parts would be an empty slide: fall back to a picture of the scene.
    const visualType = s.visualType === "diagram" && !diagram.items.length ? (s.imagePrompt.trim() ? "illustration" as const : "none" as const) : s.visualType;
    const universalDiagram = { ...diagram, items: diagram.items.map(i => ({ title: universalText(i.title), note: universalText(i.note) })) };
    return { ...s, visualType, diagram: universalDiagram, heading: universalText(s.heading), takeaway: universalText(s.takeaway), narration: "reading" in s && s.reading ? s.narration.trim() : universalNarration(cleanNarration(s.narration)), imagePrompt: s.imagePrompt.trim(), caption: universalText(s.caption), places: visualType === "map" ? s.places : [] };
  }), outroSlide()] };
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

/** Code-drawn graphics hold 2–4 short parts (steps up to 5); longer text would not fit a tablet. */
export function cleanDiagram(diagram: { layout: "steps" | "compare" | "cards"; items: { title: string; note: string }[] }) {
  const max = diagram.layout === "compare" ? 2 : diagram.layout === "steps" ? 5 : 4;
  const items = diagram.items.map(i => ({ title: i.title.trim().slice(0, 48), note: i.note.trim().slice(0, 110) })).filter(i => i.title).slice(0, max);
  return { layout: diagram.layout, items: items.length >= 2 ? items : [] };
}
