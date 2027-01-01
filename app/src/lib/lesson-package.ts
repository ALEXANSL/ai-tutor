import { createHash } from "node:crypto";
import { z } from "zod";
import { NO_EXAMPLE, NO_MAP, NO_SKETCH, slidePlanSchema, type LessonSlide } from "@/lib/lesson-slide-plan";

/**
 * A lesson written and reviewed in the subscriptions (Claude, ChatGPT/Codex) instead of by the paid API:
 * one lesson.json with the slides and their facts, one review.json with the reviewer's verdict.
 */
const factSchema = z.object({
  slide: z.number().int().min(1),
  claim: z.string().min(1),
  /** A web address, or the textbook page kept with the lesson. */
  source: z.string().min(1),
  /** The words of the source that prove the claim. */
  quote: z.string().min(1),
});
const issueSchema = z.object({
  slide: z.number().int().min(1),
  severity: z.enum(["critical", "minor"]),
  where: z.enum(["narration", "screen", "picture"]),
  problem: z.string().min(1),
  fix: z.string().min(1),
});
export const reviewSchema = z.object({
  /** The fingerprint of the lesson that was read (`lesson-kit hash`): another text needs another reading. */
  lesson: z.string(),
  author: z.enum(["claude", "chatgpt", "human"]),
  reviewer: z.enum(["claude", "chatgpt", "human"]),
  /** Every slide the reviewer looked at, as a finished picture and with its narration. */
  slidesSeen: z.array(z.number().int()),
  factsChecked: z.boolean(),
  issues: z.array(issueSchema),
  summary: z.string(),
});
export type LessonReview = z.infer<typeof reviewSchema>;
export interface LessonPackage { title: string; subject: string; math: boolean; slides: LessonSlide[]; facts: z.infer<typeof factSchema>[] }

const EMPTY = { takeaway: "", caption: "", photoQuery: "", imagePrompt: "", places: [], map: NO_MAP, diagram: { layout: "cards", items: [] }, sketch: NO_SKETCH, example: NO_EXAMPLE, visualType: "none" };

/** The author leaves out what a slide does not have. */
export function readLesson(raw: unknown): LessonPackage {
  const outer = z.object({ title: z.string().min(1), subject: z.string().min(1), math: z.boolean().default(false), slides: z.array(z.record(z.string(), z.unknown())).min(1), facts: z.array(factSchema).default([]) }).parse(raw);
  const { slides } = slidePlanSchema.parse({ slides: outer.slides.map(slide => ({ ...EMPTY, ...slide, sketch: { ...NO_SKETCH, ...(slide.sketch as object | undefined) } })) });
  return { ...outer, slides };
}

/** Changes with any word, number or picture of the lesson, and with any fact behind it. */
export const lessonHash = (lesson: LessonPackage) => createHash("sha256").update(JSON.stringify([lesson.title, lesson.subject, lesson.math, lesson.slides, lesson.facts])).digest("hex").slice(0, 16);

/** Why this lesson may not go to the app yet; nothing = it may. */
export function reviewProblems(lesson: LessonPackage, review: LessonReview): string[] {
  const seen = new Set(review.slidesSeen), unseen = lesson.slides.flatMap((_, i) => seen.has(i + 1) ? [] : [i + 1]);
  const critical = review.issues.filter(issue => issue.severity === "critical");
  return [
    ...(review.lesson !== lessonHash(lesson) ? ["The lesson changed after this review: it has to be read again."] : []),
    ...(review.author === review.reviewer ? ["The author reviewed their own lesson: another company's model or a person has to read it."] : []),
    ...(unseen.length ? [`Slides nobody looked at: ${unseen.join(", ")}.`] : []),
    ...(lesson.facts.length && !review.factsChecked ? ["The facts were not checked against their sources."] : []),
    ...critical.map(issue => `Slide ${issue.slide}, critical: ${issue.problem}`),
  ];
}
