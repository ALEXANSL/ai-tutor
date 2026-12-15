/** D-197 (Alex 2026-12-15): «не змінювати контент презентації», «слайди не чіпати», «озвуч як є» —
 * the parent wants their own slides kept and only voiced. */
const KEEP = [
  /(?:не|без)\s+(?:треба\s+|потрібно\s+|можна\s+)?(?:змін|перероб|переписув|чіпа|редагу|правити|перетвор)/iu,
  /без\s+змін/iu,
  /як\s+(?:є|есть)\b/iu,
  /(?:лише|тільки|просто)\s+озвуч/iu,
  /слайди\s+не\s+(?:чіпа|змін)/iu,
  /(?:keep|don'?t\s+change)\s+(?:the\s+)?(?:slides|content)/iu,
];
export function wantsDeckAsIs(text: string): boolean {
  return KEEP.some(re => re.test(text));
}
export const isPptxName = (name: string) => /\.pptx$/iu.test(name.trim());
