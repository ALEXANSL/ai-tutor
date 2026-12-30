import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import type { LessonSlidePlan } from "@/lib/lesson-slide-plan";
import { factCheckSchema, settleFacts, type FactState } from "@/lib/fact-check";
import { slideOnScreen } from "@/lib/slide-screen";
import { callDeckTeam, deckPromptSection } from "./team";

/** Web searches of the second look; the first one only compares with the material and the research. */
const SECOND_SEARCHES = 8;
/** Slides one first look reads, and how many looks run side by side: every statement is written out, so a part is short. */
const FIRST_PART = 8, FIRST_PARTS_MAX = 8;
/** Thinking counts towards the answer: 12,000 tokens cut the list of a 17-slide part in half (2026-12-30). */
const ANSWER = { max_tokens: 32_000, timeout_ms: 250_000 };
/** Statements one second look takes, and how many such looks run side by side. */
const SECOND_PART = 8, SECOND_PARTS_MAX = 6;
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
  if (before?.open?.length) {
    const open = before.open, size = Math.max(SECOND_PART, Math.ceil(open.length / SECOND_PARTS_MAX));
    const groups = Array.from({ length: Math.ceil(open.length / size) }, (_, i) => i * size);
    const answers = await Promise.all(groups.map(from => callDeckTeam(family, id, "review", reserve, { system, prompt: JSON.stringify({ ...base, stage: "second",
      claims: open.slice(from, from + size).map(({ slide, claim, correct }, i) => ({ n: from + i + 1, slide, claim, ...(correct ? { doubt: correct } : {}) })) }), schema: factCheckSchema }, SECOND_SEARCHES, flex, ANSWER)));
    // The checker answers for the statements it was given, in their own words; one it passed over stays without a source.
    const found = new Map(answers.flatMap(answer => answer.result.claims.map(claim => [Math.round(claim.n), claim] as const)));
    const settled = settleFacts(open.map((claim, i) => { const answer = found.get(i + 1); return answer ? { ...answer, slide: claim.slide, claim: claim.claim } : { ...claim, verdict: "unknown", source: "none" }; }),
      material, [...urls, ...answers.flatMap(answer => answer.sources.map(s => s.url))], true);
    return { confirmed: [...before.confirmed, ...settled.confirmed], issues: [...before.issues, ...settled.issues], done: true };
  }
  const slides = plan.slides.flatMap((slide, i) => slide.cover || slide.outro || slide.reading ? [] : [{ slide: i + 1, ...slideOnScreen(slide), picture: undefined, narration: slide.narration }]);
  const size = Math.max(FIRST_PART, Math.ceil(slides.length / FIRST_PARTS_MAX));
  const parts = Array.from({ length: Math.ceil(slides.length / size) }, (_, i) => slides.slice(i * size, (i + 1) * size).map(slide => slide.slide));
  const answers = await Promise.all(parts.map(part => callDeckTeam(family, id, "review", reserve, {
    system, prompt: JSON.stringify({ ...base, stage: "first", slides: slides.filter(slide => part.includes(slide.slide)) }), schema: factCheckSchema,
  }, 0, flex, ANSWER)));
  const own = answers.flatMap((answer, i) => answer.result.claims.filter(claim => parts[i]!.includes(Math.round(claim.slide))));
  return settleFacts(own, material, [...urls, ...answers.flatMap(answer => answer.sources.map(s => s.url))], false);
}
