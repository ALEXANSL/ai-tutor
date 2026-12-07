import { schoolToday, type SchoolEntryView } from "@/lib/eschool";
import { homeworkFeed, schoolEntryDay } from "@/lib/homework-feed";

export interface HomeworkItem { id: string; subject: string; text: string; due: string; href: string }
export interface HomeworkSummary { overdue: number; today: number; soon: number; open: HomeworkItem[] }

/** D-132: real homework counts for the parent overview and the child home (no fixed placeholder texts).
 * D-166: overdue homework is only counted, never listed here: it lives in its own tab. The list shows today first, then the nearest dates. */
export function homeworkSummary(entries: SchoolEntryView[], today = schoolToday(), limit = 3): HomeworkSummary {
  const feed = homeworkFeed(entries, today);
  const upcoming = [...feed.today, ...feed.week, ...feed.later]
    .filter(view => view.entry.status !== "done" && schoolEntryDay(view) >= today)
    .sort((a, b) => Number(schoolEntryDay(b) === today) - Number(schoolEntryDay(a) === today) || schoolEntryDay(a).localeCompare(schoolEntryDay(b)));
  const dueToday = upcoming.filter(view => schoolEntryDay(view) === today).length;
  return {
    overdue: feed.overdue.length,
    today: dueToday,
    soon: upcoming.length - dueToday,
    open: upcoming.slice(0, limit).map(({ id, entry }) => ({
      id,
      subject: entry.source.subject,
      text: (entry.source.text || entry.source.topic).replace(/\s+/g, " ").trim().slice(0, 140),
      due: schoolEntryDay({ id, entry }) === today ? "На сьогодні" : "Незабаром",
      href: entry.workHref ?? entry.lessonHref ?? "/school",
    })),
  };
}
