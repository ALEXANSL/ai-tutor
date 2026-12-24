import "server-only";
import { forFamily } from "@/server/db/family-scope";
import type { VoiceTarget } from "@/lib/voice";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import { getLiteratureV3LessonView } from "@/server/lessons/literatureV3View";
import { getMathCourseV2LessonView } from "@/server/lessons/mathCourseV2View";

export interface LessonLink { subjectId: string; topicId: string | null; target: VoiceTarget; questions: CourseV2QuestionView[];
  /** How the homework works of this lesson are filed. Same as in `homeworkSource`. */
  lessonKey: string }

/**
 * Child Hub: what a text lesson's link gives the narrated presentation of the same topic —
 * the selector the dialogue and homework already understand, plus the lesson's ready questions
 * (never their keys). `null` for a lesson format that has no such selector.
 */
export async function lessonLinkFromHref(familyId: string, href: string): Promise<LessonLink | null> {
  const match = /^\/(literature-v3|math-course-v2|literature-course-v2)\/([a-f0-9-]{36})$/i.exec(href);
  if (!match) return null;
  const id = match[2]!;
  if (match[1] === "literature-v3") {
    const lesson = await getLiteratureV3LessonView(familyId, id, { includeIllustrations: false });
    const first = lesson?.flow[0];
    if (!lesson || !first) return null;
    return { lessonKey: `chapter:${id}`, subjectId: lesson.subjectId, topicId: lesson.topicId, target: { kind: "chapter", lessonId: id, stepId: first.id }, questions: lesson.flow.flatMap(step => step.kind === "quiz" ? [step.question] : []) };
  }
  if (match[1] === "math-course-v2") {
    const lesson = await getMathCourseV2LessonView(familyId, id);
    const first = lesson?.screens[0];
    if (!lesson || !first) return null;
    return { lessonKey: `math:${id}`, subjectId: lesson.subjectId, topicId: lesson.topicId, target: { kind: "course", refTable: "course_v2_screens", refId: first.id }, questions: lesson.quizQuestions };
  }
  const scope = forFamily(familyId);
  const [lesson, screen] = await Promise.all([
    scope.select("literature_v2_lessons", "subject_id,topic_id").eq("id", id).maybeSingle<{ subject_id: string; topic_id: string | null }>(),
    scope.select("literature_v2_screens", "id").eq("lesson_id", id).order("order_no").limit(1).maybeSingle<{ id: string }>(),
  ]);
  if (!lesson.data || !screen.data) return null;
  return { lessonKey: `literature:${id}`, subjectId: lesson.data.subject_id, topicId: lesson.data.topic_id, target: { kind: "course", refTable: "literature_v2_screens", refId: screen.data.id }, questions: [] };
}
