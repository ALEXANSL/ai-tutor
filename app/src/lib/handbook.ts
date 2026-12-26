import { normalizedSchoolSubject, type SchoolEntry } from "./eschool";

/** What the maths (D-258) and Ukrainian (D-259) handbooks share: finding cards and marking where the class is. */
export interface BaseCard { id: string; title: string; section: string; /** 5: needed from last year. 6: this year's topic, `order` is its place in the year. */ grade: 5 | 6; order: number; words: string; match?: RegExp }
export type HandbookStatus = "past" | "now" | "ahead";
const RECENT_LESSONS = 4;

/** The cards a diary topic or a lesson title is about. */
export function matchCards<T extends BaseCard>(cards: readonly T[], title: string): T[] {
  const text = normalizedSchoolSubject(title);
  return text ? cards.filter(card => card.match?.test(text)) : [];
}

/**
 * Where the class is, from the diary: the last few recognised lessons decide, so an early revision
 * lesson about a later topic does not mark the whole year as done. Null when the diary says nothing.
 */
export function cardStatuses(cards: readonly BaseCard[], entries: readonly SchoolEntry[], today: string): Record<string, HandbookStatus> | null {
  const dated = entries.filter(({ source }) => !source.cancelled && source.lessonDate <= today && source.topic.trim())
    .map(({ source }) => ({ date: source.lessonDate, cards: matchCards(cards, source.topic) })).filter(item => item.cards.length)
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!dated.length) return null;
  const days = [...new Set(dated.map(item => item.date))].slice(0, RECENT_LESSONS);
  const recent = dated.filter(item => days.includes(item.date)).flatMap(item => item.cards);
  const reached = Math.max(...recent.map(card => card.order));
  const now = new Set(dated.filter(item => item.date === days[0]).flatMap(item => item.cards).map(card => card.id));
  return Object.fromEntries(cards.map(card => [card.id, card.grade === 5 ? "past" : now.has(card.id) ? "now" : card.order <= reached ? "past" : "ahead"]));
}

/** Every typed word must start a word of the card. */
export function searchCards<T extends BaseCard>(cards: readonly T[], sections: readonly { id: string; title: string }[], query: string): T[] {
  const terms = normalizedSchoolSubject(query).split(" ").filter(Boolean);
  if (!terms.length) return [...cards];
  return cards.filter(card => {
    const words = ` ${normalizedSchoolSubject(`${card.title} ${card.words} ${sections.find(section => section.id === card.section)?.title ?? ""}`)}`;
    return terms.every(term => words.includes(` ${term.length > 5 ? term.slice(0, -2) : term}`));
  });
}
