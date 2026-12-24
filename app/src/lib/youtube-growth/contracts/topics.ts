import { z } from "zod";
import { kindSchema } from "./report";

const text = (max: number) => z.string().trim().min(1).max(max);
/** Only shown as a link. Nobody opens or downloads it for the parent. */
const publicUrl = z.url({ protocol: /^https?$/ }).max(500).refine(u => { try { const { username, password } = new URL(u); return !username && !password; } catch { return false; } });

/** YT-10: what the parent saw, where and when. All of it is typed by hand. */
export const researchSchema = z.strictObject({
  query: text(200), language: z.enum(["uk", "en"]), region: text(60), day: z.iso.date(), source: text(120), url: publicUrl.nullable(), note: text(1000),
  /** The number comes from a service that guesses it, and YouTube itself has not confirmed it. */
  estimate: z.boolean(),
});
export type Research = z.infer<typeof researchSchema>;
/** YT-11: the lesson it could become. */
export const topicSchema = z.strictObject({ title: text(200), audience: text(200), difference: text(500), goal: text(500), check: text(500), owner: text(80) });
export type Topic = z.infer<typeof topicSchema>;

export const topicStatusSchema = z.enum(["note", "draft", "deferred", "rejected"]);
export type TopicStatus = z.infer<typeof topicStatusSchema>;
const stepSchema = z.strictObject({ at: z.iso.datetime(), by: z.string(), status: topicStatusSchema });
export const topicCardSchema = z.strictObject({
  id: z.uuid(), kind: kindSchema, status: topicStatusSchema, research: researchSchema, topic: topicSchema.nullable(),
  reason: z.string().nullable(), dueAt: z.iso.date().nullable(), version: z.int().positive(),
  /** Who changed it and when, the newest last. */
  steps: z.array(stepSchema).max(50),
});
export type TopicCard = z.infer<typeof topicCardSchema>;

export const createTopicInput = z.strictObject({ key: z.uuid(), research: researchSchema });
const version = z.int().positive(), reason = text(1000);
export const changeTopicInput = z.discriminatedUnion("to", [
  z.strictObject({ version, to: z.literal("note"), research: researchSchema }),
  z.strictObject({ version, to: z.literal("draft"), topic: topicSchema }),
  z.strictObject({ version, to: z.literal("deferred"), reason, dueAt: z.iso.date() }),
  z.strictObject({ version, to: z.literal("rejected"), reason }),
  /** Back to where it was before it was put off or refused. */
  z.strictObject({ version, to: z.literal("open") }),
]);
export type ChangeTopicInput = z.infer<typeof changeTopicInput>;
