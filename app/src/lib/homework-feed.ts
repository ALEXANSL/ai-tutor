import { schoolToday, type SchoolEntryView } from "./eschool";
import { schoolDateShift, schoolWeekStart } from "./school-schedule";

/** The day a record belongs to: homework by its due date (lesson date when
 * the teacher gave none), lessons by the lesson date. */
export const schoolEntryDay = (item: SchoolEntryView) => item.entry.source.dueDate ?? item.entry.source.lessonDate;

export interface HomeworkFeed {
  /** Due today. */
  today: SchoolEntryView[];
  /** The rest of the current week (Monday–Sunday), earliest first. */
  week: SchoolEntryView[];
  /** Everything else that is still shown, latest date first. */
  later: SchoolEntryView[];
  /** Past due and not marked «Виконано»: shown only in its own tab, latest first. */
  overdue: SchoolEntryView[];
}

const bySlot = (a: SchoolEntryView, b: SchoolEntryView) =>
  (a.entry.source.schedule?.number ?? 99) - (b.entry.source.schedule?.number ?? 99) || a.entry.source.subject.localeCompare(b.entry.source.subject, "uk");
const ascending = (a: SchoolEntryView, b: SchoolEntryView) => schoolEntryDay(a).localeCompare(schoolEntryDay(b)) || bySlot(a, b);
const descending = (a: SchoolEntryView, b: SchoolEntryView) => schoolEntryDay(b).localeCompare(schoolEntryDay(a)) || bySlot(a, b);

/** First day still worth listing: the start of this month, or of this week when the week began in the previous month. */
export function homeworkCutoff(today = schoolToday()) {
  const month = `${today.slice(0, 7)}-01`; const week = schoolWeekStart(today);
  return week < month ? week : month;
}

/**
 * D-166 (Alex 2026-12-07): homework list order. Today first, then the rest of
 * the current week, then everything else by date, latest first. Overdue
 * homework never mixes into this list: it has its own tab. Records older than
 * the current month are not listed at all.
 *
 * `useStatus` is false for the child: the child view ignores the done status
 * (teachers rarely set it), so every past date counts as overdue there.
 */
export function homeworkFeed(entries: readonly SchoolEntryView[], today = schoolToday(), useStatus = true): HomeworkFeed {
  const homework = entries.filter(view => view.entry.source.kind === "homework" && !view.entry.source.cancelled);
  const isOverdue = (view: SchoolEntryView) => schoolEntryDay(view) < today && (!useStatus || view.entry.status !== "done");
  const overdue = homework.filter(isOverdue).sort(descending);
  const cutoff = homeworkCutoff(today); const week = schoolWeekStart(today); const weekEnd = schoolDateShift(week, 6);
  const shown = homework.filter(view => !isOverdue(view) && schoolEntryDay(view) >= cutoff);
  const day = schoolEntryDay;
  return {
    today: shown.filter(view => day(view) === today).sort(bySlot),
    week: shown.filter(view => day(view) !== today && day(view) >= week && day(view) <= weekEnd).sort(ascending),
    later: shown.filter(view => day(view) < week || day(view) > weekEnd).sort(descending),
    overdue,
  };
}
