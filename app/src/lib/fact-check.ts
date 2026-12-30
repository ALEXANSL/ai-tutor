import { z } from "zod";
import type { GateIssue } from "./release-gate";

/**
 * D-265 (Alex 2026-12-30: «задача системи опиратись лише на факти… без ші галюцинацій та вигаданих фактів»):
 * every statement of fact in the finished words has a source, and code checks that the source is real: a
 * quotation must stand in the lesson's material, a link must be one the search really returned. What has
 * neither is not said to the child. Pure rules (no I/O), unit-tested.
 */
export const factCheckSchema = z.object({
  claims: z.array(z.object({
    /** The second look: the number of the statement it was given; 0 in the first look. */
    n: z.number(),
    slide: z.number(),
    /** Other slides that say the same: a wrong statement is corrected on every one of them. */
    also: z.array(z.number()),
    /** The statement, short, in the lesson's words. */
    claim: z.string(),
    verdict: z.enum(["true", "false", "unknown"]),
    /** lesson: an exact quotation from the material; web: a page that says it. */
    source: z.enum(["lesson", "web", "none"]),
    /** The quotation (5–25 words, word for word) or the address of the page. */
    evidence: z.string(),
    /** verdict "false": how it really is. */
    correct: z.string(),
  })),
});
export type FactClaim = z.infer<typeof factCheckSchema>["claims"][number];
export interface FactRecord { slide: number; claim: string; source: "lesson" | "web"; evidence: string }
export interface FactState {
  /** Slides whose statements are already listed. */
  read?: number[];
  /** Statements whose source was not found in the first look: the second look searches the web for them. */
  open?: FactClaim[];
  /** Not found in the web look that is still going on. */
  missed?: FactClaim[];
  /** Web looks already made over all open statements: what the first one did not find is looked for once more, in small groups. */
  looks?: number;
  confirmed: FactRecord[];
  issues: GateIssue[];
  done?: true;
}

const words = (text: string) => text.toLowerCase().replace(/[’ʼ`'´]/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
/** The quotation stands in the material: word for word, or with a word or two dropped or changed in its ending. */
export function quoted(material: string, quote: string) {
  const need = words(quote);
  if (need.length < 3) return false;
  const text = words(material), stem = (word: string) => word.length > 5 ? word.slice(0, -2) : word;
  if (` ${text.join(" ")} `.includes(` ${need.join(" ")} `)) return true;
  const wanted = new Set(need.map(stem)), size = need.length + 4;
  for (let from = 0; from < text.length; from += 2) {
    const window = new Set(text.slice(from, from + size).map(stem));
    let hit = 0;
    for (const word of wanted) if (window.has(word)) hit++;
    if (hit / wanted.size >= 0.85) return true;
  }
  return false;
}

export const sameUrl = (url: string) => url.trim().replace(/[?&]utm_source=openai$/u, "").replace(/#.*$/u, "").replace(/\/$/u, "").replace(/^https?:\/\/(?:www\.)?/iu, "").toLowerCase();

const slidesOf = (claim: FactClaim) => [...new Set([claim.slide, ...claim.also ?? []].map(Math.round))];

/** Sorts the checker's answers. A confirmed statement without a real source is not confirmed. */
export function settleFacts(claims: readonly FactClaim[], material: string, urls: readonly string[], last: boolean): FactState {
  const known = new Set(urls.map(sameUrl));
  const state: FactState = { confirmed: [], issues: [] }, open: FactClaim[] = [];
  for (const claim of claims) {
    const text = claim.claim.trim();
    if (!text) continue;
    const real = claim.source === "lesson" ? quoted(material, claim.evidence) : claim.source === "web" && known.has(sameUrl(claim.evidence));
    if (claim.verdict === "true" && real) state.confirmed.push({ slide: Math.round(claim.slide), claim: text.slice(0, 200), source: claim.source as "lesson" | "web", evidence: claim.evidence.trim().slice(0, 300) });
    else if (claim.verdict === "false" && (real || last)) for (const slide of slidesOf(claim)) state.issues.push({ slide, severity: "critical", where: "narration",
      problem: `Неправильний факт: «${text}». ${claim.correct.trim()}`.trim(), fix: `Напиши правильно всюди на слайді: ${claim.correct.trim() || "прибери це твердження."}${real ? ` Джерело: ${claim.evidence.trim().slice(0, 200)}` : ""}` });
    else if (!last) open.push(claim);
    else for (const slide of slidesOf(claim)) state.issues.push({ slide, severity: "critical", where: "narration",
      problem: `Факт без джерела: «${text}». Його немає ні в матеріалі уроку, ні в перевірених джерелах.`, fix: "Прибери це твердження або заміни його тим, що є в матеріалі уроку чи дослідженні. Не вигадуй іншого числа, дати чи назви." });
  }
  return last || !open.length ? { ...state, done: true } : { ...state, open };
}
