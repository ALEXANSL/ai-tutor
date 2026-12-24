import { z } from "zod";
import { errorSchema } from "./errors";
import { videoLinkSchema } from "./links";
import { previousPeriod, requestedPeriodSchema, samePeriod } from "./period";
import { channelIdSchema, completenessOf, kindSchema, reportSchema, videoIdSchema, type Report } from "./report";

/** What we know about a video itself. Lifetime counters are left out: they don't belong to a period. */
export const videoCardSchema = z.strictObject({
  videoId: videoIdSchema, title: z.string().max(500), publishedAt: z.iso.datetime(),
  durationSeconds: z.int().nonnegative().nullable(), format: z.enum(["long", "short", "unknown"]),
});
export type VideoCard = z.infer<typeof videoCardSchema>;

const sectionSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("ok"), report: reportSchema }),
  z.strictObject({ state: z.literal("failed"), error: errorSchema }),
]);
const SECTIONS = { summary: "summary", previous: "summary", days: "day", videos: "video", traffic: "traffic", reach: "summary" } as const;

/** One channel. Each part fails on its own, and nothing here belongs to the other channel. */
export const overviewSchema = z.strictObject({
  kind: kindSchema, channelId: channelIdSchema, period: requestedPeriodSchema,
  sections: z.strictObject({ summary: sectionSchema, previous: sectionSchema, days: sectionSchema, videos: sectionSchema, traffic: sectionSchema,
    /** Thumbnail impressions and CTR. Null when Google does not give them to us at all. */
    reach: sectionSchema.nullable() }),
  cards: z.array(videoCardSchema).max(200),
  /** What the videos were made from. Null when our own catalogue could not be read, which is not "nothing is linked". */
  links: z.array(videoLinkSchema).max(200).nullable(),
}).superRefine((o, ctx) => {
  for (const name of Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]) {
    const section = o.sections[name];
    if (section?.state !== "ok") continue;
    const { report } = section, issue = (message: string) => ctx.addIssue({ code: "custom", path: ["sections", name], message });
    if (report.kind !== o.kind || report.channelId !== o.channelId) issue("report of another channel");
    if (report.profile !== SECTIONS[name]) issue(`expected the ${SECTIONS[name]} profile`);
    if (!samePeriod(report.requested, name === "previous" ? previousPeriod(o.period) : o.period)) issue("report of another period");
  }
});
export type Overview = z.infer<typeof overviewSchema>;

export const metaSchema = z.strictObject({
  source: z.enum(["analytics", "reporting", "studio"]),
  coverage: z.strictObject({ from: z.iso.date(), to: z.iso.date(), missingDays: z.array(z.iso.date()) }).nullable(),
  fetchedAt: z.iso.datetime(), completeness: z.enum(["complete", "partial", "none"]), warnings: z.array(z.string()), requestId: z.uuid(),
});
export type Meta = z.infer<typeof metaSchema>;
export const metaOf = (r: Report, requestId: string): Meta => ({
  source: r.source, coverage: r.coverage, fetchedAt: r.retrievedAt, completeness: completenessOf(r), warnings: r.warnings, requestId,
});
/** The answer of any center route. */
export const replySchema = <T extends z.ZodType>(data: T) => z.union([
  z.strictObject({ data, meta: metaSchema }), z.strictObject({ error: errorSchema }),
]);
