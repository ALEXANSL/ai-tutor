import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { LessonSlidePlan } from "@/lib/lesson-slide-plan";
import { factCheckSchema, settleFacts, type FactState } from "@/lib/fact-check";
import { slideOnScreen } from "@/lib/slide-screen";
import { sharedPrompt } from "./shared-prompt";
import { callDeckTeam, deckPromptSection } from "./team";

/** Web searches of the second look; the first one only compares with the material and the research. */
const SECOND_SEARCHES = 8;
/** Slides one first look reads, and how many looks run side by side: every statement is written out, so a part is short. */
const FIRST_PART = 8, FIRST_PARTS_MAX = 8;
/** Thinking counts towards the answer: 12,000 tokens cut the list of a 17-slide part in half (2026-12-30). */
const ANSWER = { max_tokens: 32_000, timeout_ms: 250_000, effort: "low" as const };
/** Statements one second look takes, and how many such looks run side by side. */
const SECOND_PART = 10, SECOND_PARTS_MAX = 10, LAST_PART = 5;
/** Material sent to the checker; the code compares quotations with all of it. */
const MATERIAL_MAX = 60_000;

/**
 * D-265: the fact check of a finished text, before anything is drawn or voiced. The first look names every
 * statement of fact and its source; the second searches the web for those without one. Each is one
 * background step.
 */
export async function factStep(family: string, id: string, deck: NarratedDeck, plan: LessonSlidePlan, material: string, reserve: boolean): Promise<FactState> {
  const generated = deck.generated!, before = deck.gate?.facts, flex = !deck.retry?.failures;
  const research = generated.team?.research && !("skipped" in generated.team.research) ? generated.team.research : undefined;
  const verified = research ? { facts: research.facts, corrections: research.corrections, doubtful: research.doubtful } : null;
  const urls = research ? [...research.sources.map(s => s.url), ...research.facts.flatMap(f => f.sources), ...research.corrections.map(c => c.source)].filter(Boolean) : [];
  const system = deckPromptSection("fact_check");
  const base = { title: deck.title, lesson: material.slice(0, MATERIAL_MAX), research: verified };
  const state: FactState = before ?? { confirmed: [], issues: [] };
  const slides = plan.slides.flatMap((slide, i) => slide.cover || slide.outro || slide.reading ? [] : [{ slide: i + 1, ...slideOnScreen(slide), picture: undefined, narration: slide.narration }]);
  const unread = slides.filter(slide => !state.read?.includes(slide.slide));
  if (unread.length) {
    const size = Math.max(FIRST_PART, Math.ceil(unread.length / FIRST_PARTS_MAX));
    const answers = await finished(split(unread, size), part => callDeckTeam(family, id, "review", reserve, {
      system, prompt: sharedPrompt({ ...base, stage: "first" }, { slides: part }), schema: factCheckSchema }, 0, flex, ANSWER));
    const own = answers.flatMap(({ part, answer }) => answer.result.claims.flatMap(claim => part.some(slide => slide.slide === Math.round(claim.slide)) ? [{ ...claim, also: claim.also.filter(n => part.some(slide => slide.slide === Math.round(n))) }] : []));
    const settled = settleFacts(own, material, urls, false), read = [...state.read ?? [], ...answers.flatMap(({ part }) => part.map(slide => slide.slide))];
    const open = [...state.open ?? [], ...settled.open ?? []];
    return { read, confirmed: [...state.confirmed, ...settled.confirmed], issues: [...state.issues, ...settled.issues], open, ...(read.length >= slides.length && !open.length ? { done: true as const } : {}) };
  }
  if (!state.open?.length) return { ...state, open: undefined, done: true };
  const again = !!state.looks, size = again ? LAST_PART : SECOND_PART;
  const open = state.open.map((claim, i) => ({ ...claim, n: i + 1 }));
  const answers = await finished(split(open, Math.max(size, Math.ceil(open.length / SECOND_PARTS_MAX))), part => callDeckTeam(family, id, "review", reserve, { system, prompt: sharedPrompt({ ...base, stage: "second" }, { claims: part.map(({ n, slide, claim, correct }) => ({ n, slide, claim, ...(correct ? { doubt: correct } : {}) })) }), schema: factCheckSchema }, SECOND_SEARCHES, flex, ANSWER));
  // The checker answers for the statements it was given, in their own words; one it passed over stays without a source.
  const found = new Map(answers.flatMap(({ answer }) => answer.result.claims.map(claim => [Math.round(claim.n), claim] as const)));
  const asked = answers.flatMap(({ part }) => part), left = open.filter(claim => !asked.includes(claim));
  const settled = settleFacts(asked.map(claim => { const answer = found.get(claim.n); return answer ? { ...answer, slide: claim.slide, also: claim.also, claim: claim.claim } : { ...claim, verdict: "unknown", source: "none" }; }),
    material, [...urls, ...answers.flatMap(({ answer }) => answer.sources.map(s => s.url))], again);
  // What the last look did not find is a remark; what the first one did not find waits until every group has been asked.
  const missed = [...state.missed ?? [], ...settled.open ?? []], next = left.length ? { open: left, missed } : missed.length ? { open: missed, looks: 1 } : { done: true as const };
  return { read: state.read, ...(again ? { looks: 1 } : {}), confirmed: [...state.confirmed, ...settled.confirmed], issues: [...state.issues, ...settled.issues], ...next };
}

const split = <T,>(list: readonly T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** The parts that were answered. One slow part does not throw away the paid answers of the others: it is asked again in the next step. */
async function finished<T, A>(parts: T[][], ask: (part: T[]) => Promise<A>) {
  // The first part alone: the others then find the lesson's material remembered and do not pay for it again.
  const first = await Promise.allSettled(parts.slice(0, 1).map(ask));
  const results = [...first, ...await Promise.allSettled(parts.slice(1).map(ask))];
  const done = results.flatMap((result, i) => result.status === "fulfilled" ? [{ part: parts[i]!, answer: result.value }] : []);
  if (!done.length) throw (results[0] as PromiseRejectedResult).reason;
  return done;
}
