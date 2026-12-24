import { z } from "zod";
import { errorSchema } from "./errors";
import { requestedPeriodSchema, samePeriod } from "./period";
import { channelIdSchema, kindSchema, reportSchema, videoIdSchema } from "./report";

const ms = z.int().nonnegative();
/** Why there are no slides under the curve. The curve itself stays (Q16). */
export const NO_TIMELINE = ["off", "not_ours", "no_slides", "replaced", "unknown_length", "unreadable", "other_length", "failed"] as const;
/** The slides of the very file that is on YouTube. The channel's opening clip is before the first of them. */
export const timelineSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("ok"), durationMs: ms.positive(), slides: z.array(z.strictObject({ startMs: ms, heading: z.string().max(300).nullable() })).min(1).max(300) })
    .refine(t => t.slides.every((s, i) => s.startMs < (t.slides[i + 1]?.startMs ?? t.durationMs)), "slides out of order"),
  z.strictObject({ state: z.literal("none"), why: z.enum(NO_TIMELINE) }),
]);
export type Timeline = z.infer<typeof timelineSchema>;
export type SlideTimes = Pick<Extract<Timeline, { state: "ok" }>, "durationMs"> & { slides: { startMs: number }[] };

/** The slide on screen, from 0. An exact border belongs to the next slide, the very end to the last one. Null during the opening clip. */
export function slideAt({ slides }: SlideTimes, atMs: number): number | null {
  const at = slides.findLastIndex(s => s.startMs <= atMs);
  return at < 0 ? null : at;
}
/** Every slide a piece of the curve touches. One point of it can cover several short slides. */
export function slidesBetween(t: SlideTimes, fromMs: number, toMs: number): number[] {
  const first = slideAt(t, fromMs) ?? 0, last = slideAt(t, toMs);
  return last === null ? [] : Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

export const retentionSchema = z.strictObject({
  kind: kindSchema, channelId: channelIdSchema, videoId: videoIdSchema, period: requestedPeriodSchema,
  /** YouTube's own length of the video. */
  durationSeconds: z.int().positive().nullable(),
  curve: z.discriminatedUnion("state", [z.strictObject({ state: z.literal("ok"), report: reportSchema }), z.strictObject({ state: z.literal("failed"), error: errorSchema })]),
  timeline: timelineSchema,
}).superRefine((r, ctx) => {
  if (r.curve.state !== "ok") return;
  const { report } = r.curve;
  if (report.profile !== "retention" || report.videoId !== r.videoId || report.channelId !== r.channelId || report.kind !== r.kind || !samePeriod(report.requested, r.period))
    ctx.addIssue({ code: "custom", path: ["curve"], message: "the curve of something else" });
});
export type Retention = z.infer<typeof retentionSchema>;
