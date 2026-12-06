import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { getSubjectDetail } from "@/server/subjects/queries";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import { schoolSubjectCandidates } from "@/lib/eschool-subject-match";
import { normalizedSchoolSubject, type SchoolEntry, type SchoolEntryView } from "@/lib/eschool";
import { weekTopicHint, type WeekBaseTopic } from "@/lib/school-week-topics";
import type { SchoolWeek } from "@/lib/school-week";
import type { WeekPrepDay } from "@/components/parent/studio/WeekPrep";
import { subjectBaseMaterials } from "./prep-queue";
import { prepKey } from "./auto-prep";

type Subject = { id: string; name: string };
export async function schoolSubjects(familyId: string): Promise<Subject[]> {
  const { data } = await forFamily(familyId).select("subjects", "id,name:name_uk").eq("kind", "school_subject").eq("active", true).returns<Subject[]>();
  return data ?? [];
}
/** The family subject of a diary entry: the parent's link, else a unique match by name. */
export function entrySubjectId(entry: Pick<SchoolEntry, "subjectId" | "source">, subjects: readonly Subject[]) {
  if (entry.subjectId) return entry.subjectId;
  const matches = schoolSubjectCandidates(entry.source.subject, subjects);
  return matches.length === 1 ? matches[0]!.id : null;
}
/** Lessons already in the base for a subject, in curriculum order. */
export async function subjectBaseTopics(familyId: string, subjectId: string): Promise<WeekBaseTopic[]> {
  const detail = await getSubjectDetail(familyId, subjectId).catch(() => null);
  return (detail?.topics ?? []).flatMap(topic => { const href = importedLessonHref(topic); return href ? [{ id: topic.id, title: topic.title, pageFrom: topic.pageFrom, pageTo: topic.pageTo, href }] : []; });
}

/** D-144: the rows of «Підготовка на тиждень» with the existing lesson of each topic. */
export async function weekPrepDays(familyId: string, entries: readonly SchoolEntryView[], week: SchoolWeek, prep: { suggestSubjects: ReadonlySet<string>; prepared: ReadonlySet<string> } = { suggestSubjects: new Set(), prepared: new Set() }): Promise<WeekPrepDay[]> {
  const [subjects, books] = await Promise.all([schoolSubjects(familyId), subjectBaseMaterials(familyId)]);
  const subjectOf = (view: SchoolEntryView) => entrySubjectId(view.entry, subjects);
  const ids = [...new Set(week.days.flatMap(day => [...day.lessons.map(item => item.lesson), ...day.unscheduled]).map(subjectOf).filter((id): id is string => !!id))];
  const topics = new Map(await Promise.all(ids.map(async id => [id, await subjectBaseTopics(familyId, id)] as const)));
  const key = (view: SchoolEntryView) => subjectOf(view) ?? normalizedSchoolSubject(view.entry.source.subject);
  const history = new Map<string, SchoolEntryView[]>();
  for (const view of entries) { const k = key(view); history.set(k, [...(history.get(k) ?? []), view]); }
  const homeworkOf = (view: SchoolEntryView) => ({ id: view.id, topic: view.entry.source.topic.trim().slice(0, 300), text: view.entry.source.text.trim().slice(0, 600), files: view.entry.source.attachments });
  return week.days.map(day => ({ date: day.date, rows: [
    ...day.lessons.map(({ lesson, homework }) => {
      const subjectId = subjectOf(lesson);
      const hint = subjectId ? weekTopicHint(lesson.entry, homework.map(item => item.entry), history.get(key(lesson)) ?? [], topics.get(subjectId) ?? []) : null;
      const { source } = lesson.entry;
      // D-157a: a lesson with the teacher's topic in a suggested subject is pre-ticked, unless already started.
      const prepared = prep.prepared.has(prepKey(subjectId, source.topic, lesson.id));
      const suggested = !prepared && !!subjectId && prep.suggestSubjects.has(subjectId) && source.topic.trim().length >= 3 && !source.cancelled;
      return { key: lesson.id, date: day.date, lessonId: lesson.id, homework: homework.map(homeworkOf), subject: source.subject, topic: source.topic.trim().slice(0, 300), prepared, suggested,
        time: [source.schedule?.number ? `${source.schedule.number} урок` : null, source.schedule?.start].filter(Boolean).join(" · "),
        existing: hint, book: subjectId ? books.get(subjectId) ?? null : null };
    }),
    ...day.unscheduled.map(item => ({ key: item.id, date: day.date, lessonId: null, homework: [homeworkOf(item)], subject: item.entry.source.subject, topic: "", time: "", prepared: false, suggested: false, existing: null, book: (() => { const id = subjectOf(item); return id ? books.get(id) ?? null : null; })() })),
  ] }));
}
