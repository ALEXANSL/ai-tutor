import { z } from "zod";
import { videoIdSchema } from "./report";

export const itemTypeSchema = z.enum(["lesson", "course_module", "news", "short", "other"]);
export type ItemType = z.infer<typeof itemTypeSchema>;
const language = z.enum(["uk", "en"]);

/** What a video on the channel was made from. A video without one is "not linked", never a guess. */
export const videoLinkSchema = z.strictObject({
  videoId: videoIdSchema, type: itemTypeSchema,
  /** The presentation behind it, when there is one. Several Shorts may share it. */
  lessonId: z.uuid().nullable(), lessonTitle: z.string().max(500),
  /** A subject of the children's channel, a course of the adult one. */
  group: z.string().min(1).max(200).nullable(), language,
  by: z.enum(["app", "parent"]),
});
export type VideoLink = z.infer<typeof videoLinkSchema>;

export const lessonChoiceSchema = z.strictObject({ id: z.uuid(), title: z.string().max(500), group: z.string().nullable(), language });
export const linkStateSchema = z.strictObject({
  videoId: videoIdSchema, link: videoLinkSchema.nullable(),
  /** 0 when nothing was ever stored. A change made against an older one is refused. */
  version: z.int().nonnegative(), lessons: z.array(lessonChoiceSchema),
});
export type LinkState = z.infer<typeof linkStateSchema>;

/** `null` takes the link away. */
export const linkInput = z.strictObject({
  version: z.int().nonnegative(), target: z.strictObject({ lessonId: z.uuid(), short: z.boolean() }).nullable(),
});
export type LinkInput = z.infer<typeof linkInput>;
