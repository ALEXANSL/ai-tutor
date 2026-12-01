import { schoolTopicMatches } from "./eschool-topic-focus";
import type { SchoolEntry, SchoolEntryView } from "./eschool";

/** A lesson already in the base (a topic of the subject with a ready lesson), in curriculum order. */
export interface WeekBaseTopic { id: string; title: string; pageFrom: number | null; pageTo: number | null; href: string | null }
/** D-144 (PO feedback 2026-11-30): which existing lesson a diary lesson is about.
 * linked — the parent linked it in «Школа»; matched — the diary topic or homework
 * names it (title, §, pages); predicted — the diary has no topic, so it is the
 * lesson that follows the last recognised one, one step per lesson of the subject. */
export interface WeekTopicHint { topicId: string; title: string; href: string | null; how: "linked" | "matched" | "homework" | "predicted" }

const MAX_PREDICTED_STEPS = 8;
const dateOf = (entry: SchoolEntry) => entry.source.lessonDate;

function indexes(entry: SchoolEntry, topics: readonly WeekBaseTopic[]) {
  return schoolTopicMatches(entry, topics).map(id => topics.findIndex(topic => topic.id === id)).filter(index => index >= 0);
}

/** Deterministic and free: no model calls. `history` is every diary entry of the same subject. */
export function weekTopicHint(lesson: SchoolEntry, dueHomework: readonly SchoolEntry[], history: readonly SchoolEntryView[], topics: readonly WeekBaseTopic[]): WeekTopicHint | null {
  if (!topics.length) return null;
  const pick = (index: number, how: WeekTopicHint["how"]): WeekTopicHint => ({ topicId: topics[index]!.id, title: topics[index]!.title, href: topics[index]!.href, how });
  const linked = lesson.topicId ? topics.findIndex(topic => topic.id === lesson.topicId) : -1;
  if (linked >= 0) return pick(linked, "linked");
  // The teacher's topic is the evidence; homework due today belongs to the previous lesson.
  const own = lesson.source.topic.trim() ? indexes({ ...lesson, source: { ...lesson.source, text: "" } }, topics) : [];
  if (own.length) return pick(Math.min(...own), "matched");
  // No topic in the diary: the homework due today (its topic, §, pages) is what the child must master.
  const due = dueHomework.flatMap(item => indexes(item, topics));
  if (due.length) return pick(Math.min(...due), "homework");

  const date = dateOf(lesson);
  let evidence: { date: string; index: number } | null = null;
  for (const view of [...history.map(item => item.entry), ...dueHomework]) {
    if (view.source.cancelled || dateOf(view) >= date) continue;
    const found = view.topicId ? [topics.findIndex(topic => topic.id === view.topicId)].filter(index => index >= 0) : indexes(view, topics);
    if (!found.length) continue;
    const index = Math.max(...found);
    if (!evidence || dateOf(view) > evidence.date || (dateOf(view) === evidence.date && index > evidence.index)) evidence = { date: dateOf(view), index };
  }
  if (!evidence) return null;
  // Each lesson of the subject since the evidence moves one lesson on (two lessons on one day count twice).
  const key = (entry: SchoolEntry) => `${dateOf(entry)}#${String(entry.source.schedule?.number ?? 99).padStart(2, "0")}#${entry.source.externalId}`;
  const own_ = key(lesson);
  const lessonsSince = new Set(history.filter(item => item.entry.source.kind === "lesson" && !item.entry.source.cancelled && dateOf(item.entry) > evidence!.date && key(item.entry) <= own_).map(item => item.entry.source.externalId));
  lessonsSince.add(lesson.source.externalId);
  const steps = lessonsSince.size;
  const next = evidence.index + steps;
  return steps <= MAX_PREDICTED_STEPS && next < topics.length ? pick(next, "predicted") : null;
}
