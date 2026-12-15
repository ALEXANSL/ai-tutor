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
import { normalizedTopic, prepKey } from "./auto-prep";
import { preparedWorks } from "./subject-ahead";
import { worksByTopic, type PreparedWork } from "@/lib/subject-ahead";
import { studioStateLabels, type StudioState } from "@/lib/studio";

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
export async function weekPrepDays(familyId: string, entries: readonly SchoolEntryView[], week: SchoolWeek, prep: { suggestSubjects: ReadonlySet<string>; prepared: ReadonlyMap<string, string> } = { suggestSubjects: new Set(), prepared: new Map() }): Promise<WeekPrepDay[]> {
  const [subjects, books] = await Promise.all([schoolSubjects(familyId), subjectBaseMaterials(familyId)]);
  const subjectOf = (view: SchoolEntryView) => entrySubjectId(view.entry, subjects);
  const ids = [...new Set(week.days.flatMap(day => [...day.lessons.map(item => item.lesson), ...day.unscheduled]).map(subjectOf).filter((id): id is string => !!id))];
  const [topics, works] = await Promise.all([
    Promise.all(ids.map(async id => [id, await subjectBaseTopics(familyId, id)] as const)).then(list => new Map(list)),
    // D-194: lessons and presentations made any other way, so a prepared topic is not offered again.
    preparedWorks(familyId, subjects.filter(subject => ids.includes(subject.id))).catch(() => new Map<string, PreparedWork[]>()),
  ]);
  const byTopic = new Map(ids.map(id => [id, worksByTopic(works.get(id) ?? [], topics.get(id) ?? [])] as const));
  const sameTitle = (subjectId: string, topic: string) => {
    const key = normalizedTopic(topic);
    return key.length >= 3 ? (works.get(subjectId) ?? []).find(work => work.state !== "stuck" && normalizedTopic(work.title) === key) ?? null : null;
  };
  const key = (view: SchoolEntryView) => subjectOf(view) ?? normalizedSchoolSubject(view.entry.source.subject);
  const history = new Map<string, SchoolEntryView[]>();
  for (const view of entries) { const k = key(view); history.set(k, [...(history.get(k) ?? []), view]); }
  // D-189: the state of lessons already started this week, so each row says «готується» or «готово» and links to it.
  const startedIds = new Set<string>();
  for (const day of week.days) for (const { lesson } of day.lessons) {
    const id = prep.prepared.get(prepKey(subjectOf(lesson), lesson.entry.source.topic, lesson.id)); if (id) startedIds.add(id);
  }
  const states = new Map<string, string>();
  if (startedIds.size) {
    const { data } = await forFamily(familyId).select("jobs", "id,state:payload->>state").in("id", [...startedIds]).returns<{ id: string; state: string }[]>();
    for (const row of data ?? []) states.set(row.id, row.state);
  }
  const startedOf = (projectId: string | undefined) => {
    if (!projectId) return null;
    const state = states.get(projectId);
    if (!state) return null;
    return { href: `/parent/studio/${projectId}`, label: studioStateLabels[state as StudioState] ?? "Готується", done: ["ready", "published"].includes(state), stuck: ["failed", "paused", "needs_changes"].includes(state) };
  };
  const workView = (work: PreparedWork) => ({ href: work.href, label: work.state === "done" ? `Уже є ${work.kind === "deck" ? "презентація" : "урок"}` : work.state === "stuck" ? "Підготовка зупинилась" : "Уже готується", done: work.state === "done", stuck: work.state === "stuck" });
  const homeworkOf = (view: SchoolEntryView) => ({ id: view.id, topic: view.entry.source.topic.trim().slice(0, 300), text: view.entry.source.text.trim().slice(0, 600), files: view.entry.source.attachments });
  return week.days.map(day => ({ date: day.date, rows: [
    ...day.lessons.map(({ lesson, homework }) => {
      const subjectId = subjectOf(lesson);
      const hint = subjectId ? weekTopicHint(lesson.entry, homework.map(item => item.entry), history.get(key(lesson)) ?? [], topics.get(subjectId) ?? []) : null;
      const { source } = lesson.entry;
      const projectId = prep.prepared.get(prepKey(subjectId, source.topic, lesson.id));
      // D-194: a topic already prepared from the week plan, the Майстерня form or a presentation is never offered again.
      const byHint = subjectId && hint && hint.how !== "predicted" ? byTopic.get(subjectId)?.get(hint.topicId) ?? null : null;
      const known = byHint ?? (subjectId ? sameTitle(subjectId, source.topic) : null);
      const work = known && known.state !== "stuck" ? known : null;
      const started = startedOf(projectId) ?? (known ? workView(known) : null);
      const prepared = !!projectId || !!work;
      // D-194 (Alex 2026-12-15): nothing is pre-ticked; «suggested» marks the parent's main subjects for one button.
      const suggested = !prepared && !!subjectId && prep.suggestSubjects.has(subjectId) && source.topic.trim().length >= 3 && !source.cancelled;
      return { key: lesson.id, date: day.date, lessonId: lesson.id, homework: homework.map(homeworkOf), subject: source.subject, subjectKey: key(lesson), topic: source.topic.trim().slice(0, 300), prepared, suggested, started,
        time: [source.schedule?.number ? `${source.schedule.number} урок` : null, source.schedule?.start].filter(Boolean).join(" · "),
        existing: hint, book: subjectId ? books.get(subjectId) ?? null : null };
    }),
    ...day.unscheduled.map(item => ({ key: item.id, date: day.date, lessonId: null, homework: [homeworkOf(item)], subject: item.entry.source.subject, subjectKey: key(item), started: null, topic: "", time: "", prepared: false, suggested: false, existing: null, book: (() => { const id = subjectOf(item); return id ? books.get(id) ?? null : null; })() })),
  ] }));
}
