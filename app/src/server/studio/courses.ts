import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { studioPublicationVisible, studioStateLabels, type StudioProject, type StudioState } from "@/lib/studio";
import { courseProgress, type StudioCourse } from "@/lib/course-studio";
import { courseStatus } from "@/lib/course-status";
import { coursesModuleCounts } from "./course-manage";
import { STUDIO_PROJECT } from "./store";

interface Row {
  id: string; created_at: string; title: string | null; requestTitle: string; subjectName: string | null;
  mode: string; lessonCount: string; state: StudioState; cursor: string | null; spentUsd: string;
  planLessons: { title: string }[] | null; publication: StudioProject["publication"];
  childAccess: StudioProject["childAccess"]; publicationRevision: string | boolean | null;
  audience: string | null; language: string | null; versionOf: string | null; alsoEnglish: string | boolean | null; englishId: string | null; output: string | null; archived: string | boolean | null;
}
const columns = "id,created_at,title:payload->plan->>title,requestTitle:payload->request->>title,subjectName:payload->>subjectName,mode:payload->request->>mode,lessonCount:payload->request->>lessonCount,state:payload->>state,cursor:payload->>cursor,spentUsd:payload->>spentUsd,planLessons:payload->plan->lessons,publication:payload->publication,childAccess:payload->>childAccess,publicationRevision:payload->>publicationRevision,audience:payload->request->>audience,language:payload->request->>language,versionOf:payload->request->>versionOf,alsoEnglish:payload->request->>alsoEnglish,englishId:payload->languageVersions->>en,output:payload->request->>output,archived:payload->>archived";

/**
 * D-169 «Майстерня курсів»: Майстерня projects that are courses (more than one
 * lesson). Reads only the plan titles and counts, never sources or lesson text.
 */
/** D-236: until its plan is written, the English version has no English title of its own. */
export const ENGLISH_PENDING_TITLE = "Англійська версія (англійська назва з’явиться разом із планом)";

export async function listStudioCourses(familyId: string): Promise<StudioCourse[]> {
  const { data, error } = await forFamily(familyId).select("jobs", columns).eq("type", STUDIO_PROJECT).eq("payload->>version", "1")
    .eq("payload->request->>mode", "course").order("created_at", { ascending: false }).limit(100).returns<Row[]>();
  if (error) throw new Error("Не вдалося завантажити курси.");
  const rows = (data ?? []).filter(row => Number(row.lessonCount) > 1);
  // D-227: module states come from the small deck summaries; a failed read only hides the counts.
  const counts = await coursesModuleCounts(familyId, rows.map(row => ({ id: row.id, modules: row.output === "presentation", planned: row.planLessons?.length ?? 0 }))).catch(() => new Map());
  return rows.map(row => {
    const state: StudioState = Object.hasOwn(studioStateLabels, row.state) ? row.state : "failed";
    const lessons = (row.planLessons ?? []).map(lesson => lesson.title);
    const adult = row.audience === "adult", english = adult && row.language === "en";
    const visible = studioPublicationVisible({ ...row, publicationRevision: row.publicationRevision === true || row.publicationRevision === "true" });
    const archived = row.archived === true || row.archived === "true";
    return {
      audience: adult ? "adult" as const : "child" as const, language: english ? "en" as const : "uk" as const,
      versionOf: row.versionOf, englishId: row.englishId, modules: row.output === "presentation",
      // D-200: «Зробити англійську версію» once the Ukrainian adult plan is complete (or it starts by itself).
      canMakeEnglish: adult && !english && !row.versionOf && !row.englishId && lessons.length > 0 && lessons.length === (Number(row.lessonCount) || 0),
      englishPending: adult && !english && !row.englishId && (row.alsoEnglish === true || row.alsoEnglish === "true"),
      id: row.id, title: row.title || (row.versionOf && row.language === "en" ? ENGLISH_PENDING_TITLE : row.requestTitle), subjectName: row.subjectName, state, createdAt: row.created_at,
      spentUsd: Number(row.spentUsd) || 0, lessons,
      visible,
      archived, moduleCounts: counts.get(row.id) ?? null,
      status: courseStatus({ state, archived, visible, modules: counts.get(row.id) }),
      ...courseProgress({ state, planned: lessons.length, requested: Number(row.lessonCount) || 0, cursor: Number(row.cursor) || 0 }),
    };
  });
}
