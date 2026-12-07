import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { studioPublicationVisible, studioStateLabels, type StudioProject, type StudioState } from "@/lib/studio";
import { courseProgress, type StudioCourse } from "@/lib/course-studio";
import { STUDIO_PROJECT } from "./store";

interface Row {
  id: string; created_at: string; title: string | null; requestTitle: string; subjectName: string | null;
  mode: string; lessonCount: string; state: StudioState; cursor: string | null; spentUsd: string;
  planLessons: { title: string }[] | null; publication: StudioProject["publication"];
  childAccess: StudioProject["childAccess"]; publicationRevision: string | boolean | null;
}
const columns = "id,created_at,title:payload->plan->>title,requestTitle:payload->request->>title,subjectName:payload->>subjectName,mode:payload->request->>mode,lessonCount:payload->request->>lessonCount,state:payload->>state,cursor:payload->>cursor,spentUsd:payload->>spentUsd,planLessons:payload->plan->lessons,publication:payload->publication,childAccess:payload->>childAccess,publicationRevision:payload->>publicationRevision";

/**
 * D-169 «Майстерня курсів»: Майстерня projects that are courses (more than one
 * lesson). Reads only the plan titles and counts, never sources or lesson text.
 */
export async function listStudioCourses(familyId: string): Promise<StudioCourse[]> {
  const { data, error } = await forFamily(familyId).select("jobs", columns).eq("type", STUDIO_PROJECT).eq("payload->>version", "1")
    .eq("payload->request->>mode", "course").order("created_at", { ascending: false }).limit(100).returns<Row[]>();
  if (error) throw new Error("Не вдалося завантажити курси.");
  return (data ?? []).filter(row => Number(row.lessonCount) > 1).map(row => {
    const state: StudioState = Object.hasOwn(studioStateLabels, row.state) ? row.state : "failed";
    const lessons = (row.planLessons ?? []).map(lesson => lesson.title);
    return {
      id: row.id, title: row.title || row.requestTitle, subjectName: row.subjectName, state, createdAt: row.created_at,
      spentUsd: Number(row.spentUsd) || 0, lessons,
      visible: studioPublicationVisible({ ...row, publicationRevision: row.publicationRevision === true || row.publicationRevision === "true" }),
      ...courseProgress({ state, planned: lessons.length, requested: Number(row.lessonCount) || 0, cursor: Number(row.cursor) || 0 }),
    };
  });
}
