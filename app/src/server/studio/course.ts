import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { SHARED_LESSONS_CODE, SHARED_LESSONS_TITLE, isSingleLesson } from "@/lib/content-placement";
import type { StudioProject } from "@/lib/studio";

/** A family course found by code or made once (inactive until something in it is published). */
export async function ensureCourse(familyId: string, code: string, title: string) {
  const scope = forFamily(familyId);
  const created = await scope.client.from("subjects").upsert({
    owner_family_id: familyId, code, name_uk: title, kind: "course", active: false, is_stub: false, sort_order: 1000,
  }, { onConflict: "owner_family_id,code", ignoreDuplicates: true });
  if (created.error) throw new Error("Не вдалося створити курс.");
  const found = await scope.select("subjects", "id").eq("code", code).maybeSingle<{ id: string }>();
  if (found.error || !found.data) throw new Error("Не вдалося знайти курс.");
  return found.data.id;
}

/** Prepare a private course for a Studio project without an assigned subject. */
export async function ensureStudioCourse(familyId: string, projectId: string, title: string) {
  return ensureCourse(familyId, `studio_${projectId.replaceAll("-", "")}`, title);
}

/** D-182: the one shared course for single lessons that belong to no school subject. */
export const ensureSharedLessonsCourse = (familyId: string) => ensureCourse(familyId, SHARED_LESSONS_CODE, SHARED_LESSONS_TITLE);

/**
 * D-182: where a Studio project without a chosen subject goes. A real course (several lessons)
 * gets a course of its own; a single lesson goes to «Цікаві уроки», never to a course of its own.
 * (A single lesson about a school subject already got that subject when it was started.)
 */
export function studioCourseSubject(familyId: string, projectId: string, project: Pick<StudioProject, "request" | "plan">) {
  return isSingleLesson(project) ? ensureSharedLessonsCourse(familyId) : ensureStudioCourse(familyId, projectId, project.plan!.title);
}
