import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { ttlCache } from "@/server/cache/ttl";
import { guessSchoolSubject, isSingleLesson, studioProjectIdFromCode } from "@/lib/content-placement";
import { studioActive } from "@/lib/studio";
import { readStudioProject, saveStudioProject } from "@/server/studio/store";
import { ensureSharedLessonsCourse } from "@/server/studio/course";
import { DECK_TYPE, updateDeck } from "@/server/decks/store";
import { SUBJECT_VIDEO_TYPE, TOPIC_VIDEO_TYPE } from "@/server/videos/subject-videos";
import type { NarratedDeck } from "@/lib/narrated-deck";

type CourseRow = { id: string; code: string; name_uk: string; active: boolean };
export interface TidyMove { from: string; title: string; to: string; target: "school" | "shared" }
export interface TidyReport { moved: TidyMove[]; skipped: string[]; kept?: string[] }

/** Tables whose rows point at a subject; a move re-points them (nothing is deleted). */
const SUBJECT_TABLES = ["literature_v3_packages", "literature_v3_lessons", "topics", "video_lessons", "lesson_sessions", "chats"] as const;

/**
 * D-182 (Alex 2026-12-10): repairs content placed before the fix. Every single lesson that
 * became a course of its own («studio_<project>») moves to its school subject, or to the one
 * shared course «Цікаві уроки» when no school subject fits. Lessons, topics, presentations,
 * videos and the child's progress move together; the emptied course is only switched off.
 * Real courses (several lessons) are left as they are. Safe to run again: a moved course is empty.
 */
export async function tidyChildContent(familyId: string): Promise<TidyReport> {
  const scope = forFamily(familyId);
  const [courses, schools] = await Promise.all([
    scope.select("subjects", "id,code,name_uk,active").eq("kind", "course").like("code", "studio_%").returns<CourseRow[]>(),
    scope.select("subjects", "id,name:name_uk").eq("kind", "school_subject").eq("active", true).eq("is_stub", false).returns<{ id: string; name: string }[]>(),
  ]);
  if (courses.error || schools.error) throw new Error("tidy: subjects unavailable");
  const report: TidyReport = { moved: [], skipped: [], kept: [] };
  let shared: string | null = null;
  for (const course of courses.data ?? []) {
    const projectId = studioProjectIdFromCode(course.code);
    if (!projectId) continue;
    const project = await readStudioProject(familyId, projectId).catch(() => null);
    // Diagnostics (logged): why a course stays where it is.
    if (!project || !isSingleLesson(project)) { report.kept!.push(`${course.name_uk.slice(0, 40)}:${project ? `course of ${project.request.lessonCount}` : "no project"}:${course.active ? "on" : "off"}`); continue; }
    if (studioActive(project.state)) { report.skipped.push(`${course.id}:${project.state}`); continue; }
    if (!await holdsContent(familyId, course.id) && !course.active) continue;
    const school = guessSchoolSubject([project.request.title, project.request.idea, project.plan?.title, ...(project.plan?.lessons.map(l => l.title) ?? [])], schools.data ?? []);
    const to = school ?? (shared ??= await ensureSharedLessonsCourse(familyId));
    try {
      await moveSubjectContent(familyId, course.id, to, school !== null);
      if (project.publication?.subjectId === course.id || (school && !project.request.subjectId)) {
        await saveStudioProject(familyId, projectId, project, {
          ...(school ? { request: { ...project.request, subjectId: school } } : {}),
          ...(project.publication ? { publication: { ...project.publication, subjectId: to } } : {}),
        });
      }
      // The shared course is shown to the child once something in it was shown before.
      if (!school && course.active) await scope.update("subjects", { active: true, is_stub: false }).eq("id", to);
      if (await holdsContent(familyId, course.id)) { report.skipped.push(`${course.id}:still has content`); continue; }
      if (course.active) await scope.update("subjects", { active: false }).eq("id", course.id);
      report.moved.push({ from: course.id, title: course.name_uk, to, target: school ? "school" : "shared" });
    } catch (error) {
      console.error(`tidy ${course.id} failed: ${error instanceof Error ? error.message : error}`);
      report.skipped.push(`${course.id}:error`);
    }
  }
  return report;
}

/** Re-points every row of one subject to another; decks lose the «standalone course» mark in a school subject. */
async function moveSubjectContent(familyId: string, from: string, to: string, toSchool: boolean) {
  const scope = forFamily(familyId);
  for (const table of SUBJECT_TABLES) {
    const result = await scope.update(table, { subject_id: to }).eq("subject_id", from);
    // A table that does not exist in this database (an unapplied migration) is not an error here.
    if (result.error && !/does not exist|schema cache/i.test(result.error.message)) throw new Error(`${table}: ${result.error.message}`);
  }
  const decks = await scope.select("jobs", "id,payload").eq("type", DECK_TYPE).eq("payload->>subjectId", from).returns<{ id: string; payload: NarratedDeck }[]>();
  if (decks.error) throw new Error("decks unavailable");
  for (const { id, payload } of decks.data ?? []) {
    const generated = payload.generated && toSchool ? { ...payload.generated, standaloneCourse: undefined } : payload.generated;
    await updateDeck(familyId, id, payload, { subjectId: to, generated });
  }
  const videos = await scope.select("jobs", "id,payload").in("type", [SUBJECT_VIDEO_TYPE, TOPIC_VIDEO_TYPE]).eq("payload->>subjectId", from).returns<{ id: string; payload: Record<string, unknown> }[]>();
  if (videos.error) throw new Error("videos unavailable");
  for (const { id, payload } of videos.data ?? []) {
    const result = await scope.update("jobs", { payload: { ...payload, subjectId: to } }).eq("id", id);
    if (result.error) throw new Error("video move failed");
  }
}

/** Whether anything the child could see still points at the subject. */
async function holdsContent(familyId: string, subjectId: string) {
  const scope = forFamily(familyId);
  const [topics, decks] = await Promise.all([
    scope.select("topics", "id").eq("subject_id", subjectId).limit(1).returns<{ id: string }[]>(),
    scope.select("jobs", "id").eq("type", DECK_TYPE).eq("payload->>subjectId", subjectId).limit(1).returns<{ id: string }[]>(),
  ]);
  return !!(topics.data?.length || decks.data?.length);
}

/** Runs at most once per 15 minutes per family and server; never slows or breaks a page. */
const recent = ttlCache<TidyReport | null>(15 * 60_000);
export function tidyChildContentSoon(familyId: string) {
  return recent.get(familyId, () => tidyChildContent(familyId).then(report => {
    if (report.moved.length || report.skipped.length || report.kept?.length) console.warn(`D-182 tidy ${familyId}: ${JSON.stringify(report)}`);
    return report;
  }).catch(error => { console.error(`D-182 tidy failed: ${error instanceof Error ? error.message : error}`); return null; }));
}
