import type { StudioState } from "./studio";
import type { CourseStatus, ModuleCounts } from "./course-status";

/** D-169 «Майстерня курсів»: one course (a Майстерня project with more than one lesson). */
export interface StudioCourse {
  id: string; title: string; subjectName: string | null; state: StudioState; createdAt: string;
  spentUsd: number; lessons: string[]; visible: boolean; ready: number; total: number;
  /** D-200: kids' or adults' course; an adult course is Ukrainian or its separate English version. */
  audience: CourseAudience; language: "uk" | "en"; versionOf: string | null; englishId: string | null;
  canMakeEnglish: boolean; englishPending: boolean;
  /** D-203: the course is made of narrated presentation modules (`ready` = modules handed to the presentation team). */
  modules?: boolean;
  /** D-226: one status next to the title, the module states of a presentation course, and the archive mark. */
  status: CourseStatus; moduleCounts: ModuleCounts | null; archived: boolean;
}

/** D-200: the two flows of the «Майстерня курсів». */
export type CourseAudience = "child" | "adult";
export const courseAudienceParam = (value: string | undefined): CourseAudience => value === "adults" ? "adult" : "child";
/** D-200: adult courses go to the second channel (publishing there is the next step), never to the child. */
export const ADULT_CHANNEL = { handle: "@AI-TUTOR-EDU", url: "https://www.youtube.com/channel/UC93eNHWg3JODEtn1Y25D6eA" } as const;

/** Default number of lessons offered for a new course. */
export const COURSE_DEFAULT_LESSONS = 8;
/** Whole-module estimate shown before launch: plan, narrated presentation, pictures, voice. D-203: a course
 * module has a stricter review (always a second round, an extra editor pass), so about $1 more than a lesson. */
export const COURSE_LESSON_ESTIMATE_USD = 5;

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
