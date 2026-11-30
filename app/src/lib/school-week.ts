import { schoolDay, schoolStudioPrefill, isCalendarDate, type SchoolDayLesson } from "./school-day";
import { schoolToday, type SchoolEntry, type SchoolEntryView } from "./eschool";

/** D-144: how many diary lessons one preparation queue may hold (a full school week). */
export const SCHOOL_WEEK_QUEUE_MAX = 40;
/** Target length of a prepared lesson (Alex 2026-11-30: 10–30 minutes of full material). */
export const SCHOOL_PREP_MINUTES = 30;

export interface SchoolWeekDay { date: string; lessons: SchoolDayLesson[]; unscheduled: SchoolEntryView[] }
export interface SchoolWeek { monday: string; previous: string | null; next: string | null; days: SchoolWeekDay[] }

const addDays = (date: string, days: number) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };
/** Monday of the calendar week that holds `date`. */
export function weekMonday(date: string) { const day = new Date(`${date}T00:00:00Z`).getUTCDay(); return addDays(date, -((day + 6) % 7)); }

/** One school week (Mon–Sun) of the imported diary: every day that has lessons
 * or homework due, with each subject's homework attached to its lesson. Without
 * `requested` it is the week of the next lesson day. Pure: no model calls. */
export function schoolWeek(entries: readonly SchoolEntryView[], requested?: string | null, today = schoolToday()): SchoolWeek {
  const start = schoolDay(entries, null, today).date ?? today;
  const monday = weekMonday(isCalendarDate(requested) ? requested : start);
  const sunday = addDays(monday, 6);
  const live = entries.filter(view => !view.entry.source.cancelled);
  const lessonDates = live.filter(view => view.entry.source.kind === "lesson").map(view => view.entry.source.lessonDate);
  const dueDates = live.filter(view => view.entry.source.kind === "homework" && view.entry.status !== "done" && view.entry.source.dueDate).map(view => view.entry.source.dueDate!);
  const dates = [...new Set([...lessonDates, ...dueDates])].sort();
  const days = dates.filter(date => date >= monday && date <= sunday).map(date => {
    const day = schoolDay(entries, date, today);
    return { date, lessons: day.lessons, unscheduled: day.unscheduled };
  }).filter(day => day.lessons.length || day.unscheduled.length);
  const before = lessonDates.filter(date => date < monday).sort().at(-1);
  const after = lessonDates.filter(date => date > sunday).sort()[0];
  return { monday, previous: before ? weekMonday(before) : null, next: after ? weekMonday(after) : null, days };
}

type Source = SchoolEntry["source"];
const clean = (value: string) => value.replace(/\s+\n/g, "\n").trim();

/** D-144: one Studio request that prepares a full lesson for a diary lesson and
 * explains the homework due for it (or only explains homework when there is no
 * lesson). An already prepared lesson of the topic is extended, not repeated.
 * The subject's textbook is picked by the Studio itself (base sources). */
export function schoolPrepRequest(
  lesson: Pick<SchoolEntry, "source" | "subjectId" | "topicId" | "lessonHref"> | null,
  homework: Pick<SchoolEntry, "source" | "subjectId">[],
  options: { wish: string; narratedDeck: boolean; budgetUsd: number; grade: number; subjectId?: string | null },
) {
  const main: Source | undefined = lesson?.source ?? homework[0]?.source;
  if (!main) throw new Error("Порожній пункт черги.");
  const subjectId = options.subjectId ?? lesson?.subjectId ?? homework.find(item => item.subjectId)?.subjectId ?? null;
  const extend = !!(lesson && lesson.lessonHref && lesson.topicId && subjectId && subjectId === lesson.subjectId);
  const topic = clean(lesson?.source.topic ?? "");
  const tasks = homework.map(item => clean(item.source.text) || clean(item.source.topic)).filter(Boolean);
  const wish = clean(options.wish);
  const date = lesson?.source.lessonDate ?? main.dueDate ?? main.lessonDate;
  const parts = lesson ? [
    `Підготуй ${extend ? "розширений " : ""}урок до шкільної теми «${topic || main.subject}» з предмета «${main.subject}» на ${date}.`,
    "Це повноцінний урок на 20–30 хвилин, як у професійного вчителя: мета, пояснення від простого до складного, кілька розібраних прикладів, типові помилки, практика з поступовим ускладненням і підсумок. Не скорочуй матеріал до кількох тез.",
    "Опирайся насамперед на підручник і матеріали предмета, за якими вчиться дитина; доповнюй лише перевіреними фактами.",
  ] : [
    `Допоможи дитині зрозуміти й самостійно виконати домашнє завдання з предмета «${main.subject}»${main.dueDate ? ` (здати ${main.dueDate})` : ""}.`,
    "Поясни потрібне правило чи прийом простими словами, розбери на прикладі схоже завдання з іншими даними, дай коротку перевірку розуміння. Опирайся на підручник предмета.",
  ];
  if (tasks.length) parts.push(
    `${lesson ? "Окремим розділом розбери домашнє завдання до цього уроку" : "Домашнє завдання зі щоденника"}: поясни, що треба зробити й як, розбери схоже завдання з іншими даними. Готових відповідей до самого завдання не давай.`,
    `Завдання зі щоденника:\n${tasks.map((task, index) => tasks.length > 1 ? `${index + 1}. ${task}` : task).join("\n")}`,
  );
  if (wish) parts.push(`Побажання тата до цього уроку:\n${wish}`);
  const fallback = schoolStudioPrefill(main);
  const title = (lesson ? `${main.subject}: ${topic || "урок"}${tasks.length ? " + ДЗ" : ""}` : fallback.title).slice(0, 200);
  return {
    mode: extend ? "extension" as const : "course" as const,
    targetLanguage: /англій/iu.test(main.subject) ? "en" as const : /німець/iu.test(main.subject) ? "de" as const : null,
    title, idea: parts.join("\n\n").slice(0, 20000), sourceText: "",
    subjectId, topicId: extend ? lesson!.topicId : null, materialId: null, pageFrom: null, pageTo: null,
    age: 12, grade: options.grade, lessonCount: 1, minutes: SCHOOL_PREP_MINUTES, budgetUsd: options.budgetUsd, narratedDeck: options.narratedDeck,
  };
}
