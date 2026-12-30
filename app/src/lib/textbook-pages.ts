/** D-265: which pages of the textbook a lesson is about. Pure rules (no I/O), unit-tested. */
export interface PageHit { materialId: string; title: string; page: number; snippet: string }

/** The textbook topic named in a prepared-ahead request («…до теми підручника «Кругові діаграми»…»). */
export const topicOf = (wishes: string) => wishes.match(/теми підручника «([^»]+)»/u)?.[1]?.trim() || null;

const PAGES_MAX = 14;
/** Pages before and after the best page when the request names none. */
const BEFORE = 2, AFTER = 4;
/** A contents page names every topic and explains none. */
const isContents = (text: string) => /(?:\.\s*){6,}|…{2,}/u.test(text);

export function textbookPages(hits: readonly PageHit[], wishes: string): { materialId: string; title: string; pages: number[] } | null {
  const useful = hits.filter(hit => !isContents(hit.snippet));
  const best = useful[0];
  if (!best) return null;
  const named = wishes.match(/сторінк[аи] (\d{1,3})(?:[–-](\d{1,3}))?/u);
  const range = (from: number, to: number) => Array.from({ length: Math.min(PAGES_MAX, Math.max(1, to - from + 1)) }, (_, i) => from + i);
  if (named) {
    const from = Number(named[1]), to = Number(named[2] ?? named[1]);
    // The subject may have two books (maths, parts 1 and 2): the one whose found pages are these.
    const book = useful.find(hit => hit.page >= from && hit.page <= to) ?? best;
    return { materialId: book.materialId, title: book.title, pages: range(from, to) };
  }
  const pages = new Set(range(Math.max(1, best.page - BEFORE), best.page + AFTER));
  // Other good pages of the same book, near enough to be the same paragraph.
  for (const hit of useful.slice(1, 5)) if (hit.materialId === best.materialId && Math.abs(hit.page - best.page) <= 12) pages.add(hit.page);
  return { materialId: best.materialId, title: best.title, pages: [...pages].sort((a, b) => a - b).slice(0, PAGES_MAX) };
}
