import { z } from "zod";
import { kindSchema, videoIdSchema } from "./report";

/** G3 of docs/youtube-growth/growth.md. None of these steps changes anything on YouTube. */
export const statusSchema = z.enum(["draft", "in_review", "approved", "observed", "evaluated", "closed", "rejected", "deferred"]);
export type ActionStatus = z.infer<typeof statusSchema>;
export const fieldSchema = z.enum(["title", "thumbnail"]);
export type ChangedField = z.infer<typeof fieldSchema>;
export const goalSchema = z.enum(["views", "impressionsCtr", "averageViewDuration"]);
const text = (max: number) => z.string().trim().min(1).max(max);

/** Written down before the change, so the result can't pick its own measure afterwards. One thing changes at a time. */
export const planSchema = z.strictObject({
  field: fieldSchema, check: text(1000), goal: goalSchema, guard: goalSchema, days: z.union([z.literal(7), z.literal(14), z.literal(28)]), stop: text(500),
}).refine(p => p.goal !== p.guard, { path: ["guard"], message: "the guard has to be another number" });
export type Plan = z.infer<typeof planSchema>;

export const variantContentSchema = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("title"), text: text(100), why: text(500) }),
  /** What the cover should show. The picture itself is made elsewhere. */
  z.strictObject({ field: z.literal("thumbnail"), brief: text(1000), alt: text(300), source: text(300), why: text(500), rights: z.literal(true) }),
]);
export type VariantContent = z.infer<typeof variantContentSchema>;
export const variantSchema = z.strictObject({ id: z.uuid(), slot: z.int().min(1).max(3), version: z.int().positive(), at: z.iso.datetime(), content: variantContentSchema });
export type Variant = z.infer<typeof variantSchema>;

export const evidenceSchema = z.strictObject({
  /** The day the parent changed it in Studio, and where that can be seen. */
  day: z.iso.date(), url: z.url({ protocol: /^https$/, hostname: /^(www\.youtube\.com|youtu\.be|studio\.youtube\.com)$/ }).max(500), note: text(500).optional(),
  /** Something else changed too, so nothing can be said about the reason. */
  mixed: z.boolean(),
});
export const resultSchema = z.strictObject({ verdict: z.enum(["keep", "revert", "repeat", "unclear"]), note: text(1000), fewData: z.boolean() });
export type Result = z.infer<typeof resultSchema>;

export const actionSchema = z.strictObject({
  id: z.uuid(), kind: kindSchema, videoId: videoIdSchema, title: z.string(), status: statusSchema, plan: planSchema,
  reason: z.string().nullable(), dueAt: z.iso.date().nullable(), chosenId: z.uuid().nullable(),
  evidence: evidenceSchema.nullable(), result: resultSchema.nullable(), version: z.int().positive(), updatedAt: z.iso.datetime(),
  /** Every version of every slot, the newest first. */
  variants: z.array(variantSchema),
});
export type Action = z.infer<typeof actionSchema>;

export const createActionInput = z.strictObject({ key: z.uuid(), videoId: videoIdSchema, plan: planSchema });
const at = { version: z.int().positive() }, reason = text(1000);
export const changeActionInput = z.discriminatedUnion("to", [
  z.strictObject({ ...at, to: z.literal("plan"), plan: planSchema }),
  z.strictObject({ ...at, to: z.literal("draft") }),
  z.strictObject({ ...at, to: z.literal("in_review") }),
  z.strictObject({ ...at, to: z.literal("approved"), variantId: z.uuid() }),
  z.strictObject({ ...at, to: z.literal("observed"), evidence: evidenceSchema }),
  z.strictObject({ ...at, to: z.literal("evaluated"), result: resultSchema }),
  z.strictObject({ ...at, to: z.literal("closed") }),
  z.strictObject({ ...at, to: z.literal("rejected"), reason }),
  z.strictObject({ ...at, to: z.literal("deferred"), reason, dueAt: z.iso.date() }),
]);
export type ChangeActionInput = z.infer<typeof changeActionInput>;
export const addVariantInput = z.strictObject({ ...at, slot: z.int().min(1).max(3), content: variantContentSchema });
export type AddVariantInput = z.infer<typeof addVariantInput>;

export const historySchema = z.strictObject({
  entries: z.array(z.strictObject({
    id: z.int().positive(), at: z.iso.datetime(), videoId: videoIdSchema.nullable(), actionId: z.uuid().nullable(),
    event: z.enum(["link", "created", "step", "edited", "variant", "import"]),
    from: statusSchema.nullable(), to: statusSchema.nullable(), version: z.int().positive().nullable(), note: z.string().nullable(),
  })),
  next: z.int().positive().nullable(),
});
export type History = z.infer<typeof historySchema>;
