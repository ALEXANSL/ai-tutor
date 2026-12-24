import { z } from "zod";
import { statusSchema } from "./actions";
import { addDays, calendarDate, lastFinishedDay, periodSchema, type Period } from "./period";
import { kindSchema, videoIdSchema } from "./report";

/** YT-12: what the family paid providers for. Our own rendering costs nothing and is not listed. */
export const partSchema = z.enum(["text", "pictures", "voice", "checks", "publishing"]);
export type CostPart = z.infer<typeof partSchema>;
/** Currencies are never added together: there is no agreed rate. */
const moneySchema = z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), amount: z.number().nonnegative() });
export type Money = z.infer<typeof moneySchema>;
export const costSchema = z.strictObject({
  total: z.array(moneySchema), parts: z.array(z.strictObject({ part: partSchema, total: z.array(moneySchema) })),
  /** Paid calls whose price is not known. With any of them the total is only the confirmed part. */
  unknown: z.int().nonnegative(), from: calendarDate.nullable(), to: calendarDate.nullable(),
});
export type Cost = z.infer<typeof costSchema>;

/** One lesson behind the video. Its Short is cut from the same lesson, so there is nothing to pay twice. */
export const videoCostSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("ok"), title: z.string(), cost: costSchema,
    /** Planning and research of the whole course. Not split between its lessons: no rule was agreed. */
    shared: z.strictObject({ title: z.string(), lessons: z.int().positive(), cost: costSchema }).nullable() }),
  z.strictObject({ state: z.literal("not_ours") }),
]);
export type VideoCost = z.infer<typeof videoCostSchema>;

const taskSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("decision"), id: z.uuid(), videoId: videoIdSchema, title: z.string(), status: statusSchema, owner: z.string(), due: calendarDate }),
  z.strictObject({ type: z.literal("topic"), id: z.uuid(), title: z.string(), status: z.enum(["draft", "deferred"]), owner: z.string(), due: calendarDate }),
]);
export type Task = z.infer<typeof taskSchema>;
export const gapSchema = z.enum(["costs", "decisions", "topics"]);
/** YT-13. Google's numbers are not in here: the screen reads them live (D-255). */
export const digestContentSchema = z.strictObject({
  /** What could not be read. The rest of the report stands. */
  gaps: z.array(gapSchema),
  costs: z.strictObject({ cost: costSchema, works: z.array(z.strictObject({ id: z.uuid(), title: z.string(), shared: z.boolean(), cost: costSchema })) }).nullable(),
  decided: z.array(z.strictObject({ id: z.uuid(), videoId: videoIdSchema, title: z.string(), status: statusSchema })),
  /** At most three, the most urgent first. */
  priorities: z.array(taskSchema).max(3), next: z.array(taskSchema).max(10),
});
export type DigestContent = z.infer<typeof digestContentSchema>;
export const digestSchema = z.strictObject({
  id: z.uuid(), kind: kindSchema, week: periodSchema, revision: z.int().positive(), content: digestContentSchema,
  revisions: z.array(z.strictObject({ revision: z.int().positive(), at: z.iso.datetime(), by: z.string() })).min(1),
});
export type Digest = z.infer<typeof digestSchema>;

/** One nightly run of the center, seen from one channel (T17). */
export const runSchema = z.strictObject({ at: z.iso.datetime(), cleanup: z.enum(["ok", "failed"]), digest: z.enum(["made", "present", "failed"]) });
export type Run = z.infer<typeof runSchema>;
export const reportsSchema = z.strictObject({ week: periodSchema, digests: z.array(digestSchema), runs: z.array(runSchema) });
export type Reports = z.infer<typeof reportsSchema>;

/** The last Monday to Sunday that is over at YouTube. */
export function lastFullWeek(now: Date): Period {
  const day = lastFinishedDay(now), to = addDays(day, -(new Date(`${day}T00:00:00Z`).getUTCDay()));
  return { from: addDays(to, -6), to };
}
export const createDigestInput = z.strictObject({ from: calendarDate }).refine(i => new Date(`${i.from}T00:00:00Z`).getUTCDay() === 1, "a week starts on Monday");
