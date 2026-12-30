import { z } from "zod";

/**
 * D-150 (Alex 2026-12-03): the YouTube channel is a public, free way to share lessons with
 * other children, so every lesson passes an independent quality check before upload. Pure
 * rules (no I/O) so they are unit-tested. What happens next is decided by the gate (D-265, lib/release-gate.ts).
 */
export const lessonQualitySchema = z.object({
  scores: z.object({ facts: z.number(), age: z.number(), safety: z.number(), clarity: z.number(), visuals: z.number() }),
  summary: z.string(),
  issues: z.array(z.object({
    slide: z.number(),
    severity: z.enum(["critical", "minor"]),
    where: z.enum(["narration", "screen", "picture"]),
    problem: z.string(),
    fixedNarration: z.string(),
  })),
});
export type LessonQuality = z.infer<typeof lessonQualitySchema>;

/** D-172 (2026-12-08): a lesson whose pictures were not drawn (an image service out of money or a
 * retired model) is not uploaded: on the teen-development deck 20 of 50 slides went out bare.
 * Counts the slides that planned a picture and have none; the cover never has one. */
export function missingPictures(slides: { cover?: true; visualType?: string; visual?: { kind: string; path?: string }; pictureOff?: boolean }[]) {
  const planned = slides.filter(s => !s.cover && !s.pictureOff && s.visualType && s.visualType !== "none");
  const missing = planned.filter(s => !s.visual?.path).length;
  return { planned: planned.length, missing, hold: missing > Math.max(2, Math.floor(planned.length * 0.15)) };
}
