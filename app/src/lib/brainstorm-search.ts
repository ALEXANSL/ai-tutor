import { rememberedSummary, type BrainstormMessage, type OwnerDecision, type Summary } from "./brainstorm";

/** Search inside discussions: free, no AI and no index. Pure rules; reading lives in `server/brainstorm/search`. */

export type FragmentKind = "decision" | "comment" | "verdict" | "agreed" | "next" | "disagreement";
export const FRAGMENT_LABEL: Record<FragmentKind, string> = {
  decision: "Твоє рішення", comment: "Твій коментар", verdict: "Висновок ШІ", agreed: "Домовленість ШІ", next: "Наступний крок", disagreement: "Розбіжність",
};
export interface Fragment { kind: FragmentKind; text: string; at?: string }

const APOSTROPHES = /[ʼ’‘`´]/g;
const normalize = (text: string) => text.normalize("NFC").replace(APOSTROPHES, "'").toLocaleLowerCase("uk-UA");
const WORD = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu;

/**
 * Ukrainian endings change («озвучення» — «озвученням»), so a longer word is compared without its
 * last letters. A number must be exact: «45» is not «450».
 */
function wordTest(word: string) {
  if (/^\d+$/.test(word)) return (text: string) => (text.match(WORD) ?? []).some(w => w === word);
  const stem = word.length >= 5 ? word.slice(0, Math.max(4, word.length - 2)) : word;
  return (text: string) => text.includes(word) || (text.match(WORD) ?? []).some(w => w.startsWith(stem));
}
const tests = (q: string) => (normalize(q).match(WORD) ?? []).map(wordTest);

/** Every word of the search appears somewhere in the texts. */
export function matchesText(texts: readonly (string | null | undefined)[], q: string) {
  const hay = normalize(texts.filter(Boolean).join("\n"));
  const words = tests(q);
  // A search of signs alone («%», «§») is still a search, not an empty one.
  return words.length ? words.every(test => test(hay)) : hay.includes(normalize(q).trim());
}

/** The parent's decisions and comments first (own words outweigh the AIs' advice), then the summary. */
export function fragmentsOf(room: { summary?: Partial<Summary> | null; messages?: readonly BrainstormMessage[] | null; decisions?: readonly OwnerDecision[] | null; forgotten?: readonly string[] | null }): Fragment[] {
  const summary = room.summary && rememberedSummary(room.summary, room.forgotten);
  const list = (kind: FragmentKind, texts: readonly string[] | undefined): Fragment[] => (texts ?? []).map(text => ({ kind, text }));
  return [
    ...(room.decisions ?? []).filter(d => !d.withdrawnAt).reverse().map((d): Fragment => ({ kind: "decision", text: d.text, at: d.at })),
    ...(room.messages ?? []).filter(m => m.speaker === "alex").reverse().map((m): Fragment => ({ kind: "comment", text: m.text, at: m.at })),
    ...list("verdict", summary?.verdict ? [summary.verdict] : []),
    ...list("agreed", summary?.agreed),
    ...list("next", summary?.nextSteps),
    ...list("disagreement", summary?.disagreements),
  ];
}

/** The fragments that explain why a discussion was found: those with the most of the searched words. */
export function bestFragments(fragments: readonly Fragment[], q: string, max = 2) {
  const words = tests(q);
  return fragments
    .map(fragment => ({ fragment, score: words.filter(test => test(normalize(fragment.text))).length }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map(x => x.fragment);
}

/** A short piece of a long text around the first match. */
export function excerpt(text: string, q: string, length = 180) {
  const clean = text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  if (clean.length <= length) return clean;
  const words = tests(q);
  const hit = [...clean.matchAll(WORD)].find(m => words.some(test => test(normalize(m[0]))))?.index ?? 0;
  const near = Math.max(0, Math.min(hit - Math.floor(length / 3), clean.length - length));
  const start = near === 0 ? 0 : clean.indexOf(" ", near) + 1;
  const piece = clean.slice(start, start + length).trim();
  return `${start > 0 ? "…" : ""}${piece}${start + length < clean.length ? "…" : ""}`;
}
