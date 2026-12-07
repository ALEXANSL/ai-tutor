import type { StudioState } from "./studio";

/** D-167 «Майстерня курсів»: one course (a Майстерня project with more than one lesson). */
export interface StudioCourse {
  id: string; title: string; subjectName: string | null; state: StudioState; createdAt: string;
  spentUsd: number; lessons: string[]; visible: boolean; ready: number; total: number;
}

/** Default number of lessons offered for a new course. */
export const COURSE_DEFAULT_LESSONS = 8;
/** Whole-lesson estimate shown before launch (same as AUTO_PREP_TOPIC_ESTIMATE_USD: plan, lesson, pictures, voice). */
export const COURSE_LESSON_ESTIMATE_USD = 4;

/** The Майстерня limit for a course (preparation only; presentations use the family AI budget): $2 a lesson, within the studio cap. */
export function courseStudioBudget(lessons: number) {
  return Math.min(250, Math.max(3, Math.round(lessons) * 2));
}

const FINISHED: StudioState[] = ["ready", "published", "publishing", "withdrawn"];

/**
 * How many lessons of a course are prepared. Lessons are made one after another:
 * `cursor` is the lesson in work, so all before it are done; a finished project has all.
 */
export function courseProgress(p: { state: StudioState; planned: number; requested: number; cursor: number }): { ready: number; total: number } {
  const total = Math.max(p.planned, p.planned ? 0 : p.requested);
  if (FINISHED.includes(p.state)) return { ready: total, total };
  if (p.state === "planning" || p.state === "plan_ready" || !p.planned) return { ready: 0, total };
  return { ready: Math.min(total, Math.max(0, p.cursor)), total };
}
