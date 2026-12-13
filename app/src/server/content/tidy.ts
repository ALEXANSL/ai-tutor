import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { ttlCache } from "@/server/cache/ttl";
import { SHARED_LESSONS_CODE, guessSchoolSubject, isSingleLesson, studioProjectIdFromCode } from "@/lib/content-placement";
import { studioActive } from "@/lib/studio";
import { STUDIO_PROJECT, readStudioProject, saveStudioProject } from "@/server/studio/store";
import { studioDeckId } from "@/server/decks/lesson-deck";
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
    // Every school subject, also one still shown as «скоро» or hidden: a lesson in it makes it visible.
    scope.select("subjects", "id,name:name_uk").eq("kind", "school_subject").returns<{ id: string; name: string }[]>(),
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
      await moveSubjectContent(familyId, { subject: course.id }, to, school !== null);
      if (school) await showSchoolSubject(familyId, school);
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
  await rehomeSharedLessons(familyId, schools.data ?? [], report);
  return report;
}

/**
 * D-182 (Alex 2026-12-11): a lesson that went to «Цікаві уроки» because its school subject was
 * not recognised (or was still «скоро») moves to that subject once it is recognised.
 */
async function rehomeSharedLessons(familyId: string, schools: { id: string; name: string }[], report: TidyReport) {
  const scope = forFamily(familyId);
  const shared = await scope.select("subjects", "id").eq("code", SHARED_LESSONS_CODE).maybeSingle<{ id: string }>();
  if (shared.error || !shared.data) return;
  const rows = await scope.select("jobs", "id").eq("type", STUDIO_PROJECT).eq("payload->publication->>subjectId", shared.data.id).limit(200).returns<{ id: string }[]>();
  for (const { id } of rows.data ?? []) {
    const project = await readStudioProject(familyId, id).catch(() => null);
    if (!project?.publication || studioActive(project.state) || !isSingleLesson(project)) continue;
    const school = guessSchoolSubject([project.request.title, project.request.idea, project.plan?.title, ...(project.plan?.lessons.map(l => l.title) ?? [])], schools);
    if (!school) continue;
    try {
      const count = Math.max(project.publication.lessons.length, project.plan?.lessons.length ?? 0, 1);
      await moveSubjectContent(familyId, {
        topics: project.publication.lessons.map(lesson => lesson.topicId), packageId: project.publication.packageId,
        decks: Array.from({ length: count }, (_, index) => studioDeckId(familyId, id, index)),
      }, school, true);
      await saveStudioProject(familyId, id, project, { request: { ...project.request, subjectId: school }, publication: { ...project.publication, subjectId: school } });
      await showSchoolSubject(familyId, school);
      report.moved.push({ from: shared.data.id, title: project.plan?.title ?? project.request.title, to: school, target: "school" });
    } catch (error) {
      console.error(`tidy shared ${id} failed: ${error instanceof Error ? error.message : error}`);
      report.skipped.push(`${id}:error`);
    }
  }
  // Presentation-only lessons (no text lesson, so no project publication) are decks without a topic:
  // their own title and source text (which carries «з предмета «X»») decide.
  const decks = await scope.select("jobs", "id,payload").eq("type", DECK_TYPE).eq("payload->>subjectId", shared.data.id).limit(300).returns<{ id: string; payload: NarratedDeck }[]>();
  for (const { id, payload } of decks.data ?? []) {
    if (payload.topicId || payload.digest) continue;
    const school = guessSchoolSubject([payload.title, payload.generated?.source?.slice(0, 4000), payload.generated?.wishes], schools);
    if (!school) continue;
    try {
      const generated = payload.generated ? { ...payload.generated, standaloneCourse: undefined } : payload.generated;
      await updateDeck(familyId, id, payload, { subjectId: school, generated });
      await showSchoolSubject(familyId, school);
      report.moved.push({ from: shared.data.id, title: payload.title, to: school, target: "school" });
    } catch (error) {
      console.error(`tidy deck ${id} failed: ${error instanceof Error ? error.message : error}`);
      report.skipped.push(`${id}:error`);
    }
  }
  // «Цікаві уроки» with nothing left in it is not shown as an empty tile.
  if (!await holdsContent(familyId, shared.data.id)) await scope.update("subjects", { active: false }).eq("id", shared.data.id).eq("active", true);
}

/** A school subject with a lesson is shown to the child (not hidden, not «скоро»). */
async function showSchoolSubject(familyId: string, subjectId: string) {
  const result = await forFamily(familyId).update("subjects", { active: true, is_stub: false }).eq("id", subjectId).eq("kind", "school_subject");
  if (result.error) throw new Error("subject not shown");
}

type Selection = { subject: string } | { topics: string[]; packageId: string; decks: string[] };

/** Re-points every row of one subject to another; decks lose the «standalone course» mark in a school subject. */
async function moveSubjectContent(familyId: string, from: Selection, to: string, toSchool: boolean) {
  const scope = forFamily(familyId);
  for (const table of SUBJECT_TABLES) {
    const query = scope.update(table, { subject_id: to });
    const result = "subject" in from ? await query.eq("subject_id", from.subject)
      : table === "literature_v3_packages" ? await query.eq("id", from.packageId)
        : table === "literature_v3_lessons" ? await query.eq("package_id", from.packageId)
          : table === "topics" ? await query.in("id", from.topics.length ? from.topics : ["00000000-0000-0000-0000-000000000000"])
            : await query.in("topic_id", from.topics.length ? from.topics : ["00000000-0000-0000-0000-000000000000"]);
    // A table that does not exist in this database (an unapplied migration) is not an error here.
    if (result.error && !/does not exist|schema cache/i.test(result.error.message)) throw new Error(`${table}: ${result.error.message}`);
  }
  const deckQuery = scope.select("jobs", "id,payload").eq("type", DECK_TYPE);
  const decks = await ("subject" in from ? deckQuery.eq("payload->>subjectId", from.subject) : deckQuery.in("id", from.decks.length ? from.decks : ["00000000-0000-0000-0000-000000000000"])).returns<{ id: string; payload: NarratedDeck }[]>();
  if (decks.error) throw new Error("decks unavailable");
  for (const { id, payload } of decks.data ?? []) {
    const generated = payload.generated && toSchool ? { ...payload.generated, standaloneCourse: undefined } : payload.generated;
    await updateDeck(familyId, id, payload, { subjectId: to, generated });
  }
  const videoQuery = scope.select("jobs", "id,payload").in("type", [SUBJECT_VIDEO_TYPE, TOPIC_VIDEO_TYPE]);
  const videos = await ("subject" in from ? videoQuery.eq("payload->>subjectId", from.subject) : videoQuery.in("payload->>topicId", from.topics.length ? from.topics : ["-"])).returns<{ id: string; payload: Record<string, unknown> }[]>();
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
    scope.select("jobs", "id").eq("type", DECK_TYPE).eq("deck_card->>subjectId", subjectId).limit(1).returns<{ id: string }[]>(),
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
