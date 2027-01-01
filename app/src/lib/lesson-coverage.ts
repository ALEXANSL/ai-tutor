import type { FactSheet, TeachingBrief } from "./deck-team";

/** D-268 (Alex 2027-01-01: «пріоритет повнота викладення матеріалів теми, а не просто урок»): every term the
 * source analyst found must be explained by some slide of the plan. Compared by word stems, so cases and
 * endings do not matter. On 60 lessons of December this named 37 of 344 terms, nearly all truly left out. */
const clean = (text: string) => text.toLowerCase().replace(/[’ʼ`']/gu, "");
const words = (text: string) => clean(text).match(/[^\W\d_]+|[а-яіїєґё]+/giu)?.filter(word => word.length >= 4) ?? [];
const stem = (word: string) => word.length > 5 ? word.slice(0, Math.max(4, word.length - 3)) : word.slice(0, 4);

export function missingTerms(factSheet: Pick<FactSheet, "terms"> | undefined, plan: TeachingBrief["slidePlan"]): { term: string; meaning: string }[] {
  const text = clean(plan.map(slide => [slide.purpose, slide.idea, slide.image, ...(slide.mustShow ?? [])].join(" ")).join("\n"));
  const seen = new Set<string>();
  return (factSheet?.terms ?? []).filter(({ term }) => {
    const key = clean(term).trim(), parts = words(term.replace(/\(.*?\)/gu, ""));
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return parts.length > 0 && !parts.every(word => text.includes(stem(word)));
  });
}

/** Puts the council's extra slides into the plan; `after` is a slide number of the plan as it was (0 = first). */
export function insertPlanned(plan: TeachingBrief["slidePlan"], insert: (TeachingBrief["slidePlan"][number] & { after: number })[], max: number): TeachingBrief["slidePlan"] {
  const room = Math.max(0, max - plan.length);
  const extra = insert.filter(slide => slide.idea.trim()).slice(0, room).map(({ after, ...slide }) => ({ after: Math.max(0, Math.min(plan.length, Math.round(after) || 0)), slide }));
  return [0, ...plan.map((_, i) => i + 1)].flatMap(n => [...(n ? [plan[n - 1]!] : []), ...extra.filter(item => item.after === n).map(item => item.slide)]);
}
