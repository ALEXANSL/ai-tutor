import { z } from "zod";
import { fieldSchema } from "./actions";
import { kindSchema, videoIdSchema } from "./report";

/** D-262: the marketing team inside the center (docs/marketing/team.md). Nothing it writes changes YouTube by itself. */
export const PROMO_STEPS = ["research", "strategy", "editing", "review", "fix", "recheck"] as const;
export const promoStepSchema = z.enum(PROMO_STEPS);
export type PromoStep = z.infer<typeof promoStepSchema>;
/** No new paid step once a run has cost this much. */
export const PROMO_STOP_USD = 1;
export const PROMO_WISHES_MAX = 500;

const text = (max: number) => z.string().trim().min(1).max(max);
export const promoTopicSchema = z.strictObject({
  title: text(200), query: text(200), language: z.enum(["uk", "en"]), audience: text(200), difference: text(500), goal: text(500), check: text(500), why: text(1000),
  /** Only an address the search really returned. */
  source: z.string().nullable(),
});
export type PromoTopic = z.infer<typeof promoTopicSchema>;
export const promoVideoSchema = z.strictObject({ videoId: videoIdSchema, current: z.string(), field: fieldSchema, titles: z.array(text(100)).max(2), brief: z.string().max(1000), alt: z.string().max(300), why: text(500), check: text(1000) });
export type PromoVideo = z.infer<typeof promoVideoSchema>;
export const promoPostSchema = z.strictObject({ place: text(200), why: text(500), text: text(1200), videoId: videoIdSchema.nullable() });
export type PromoPost = z.infer<typeof promoPostSchema>;
export const promoPlanSchema = z.strictObject({ summary: z.string().max(1000), topics: z.array(promoTopicSchema).max(3), videos: z.array(promoVideoSchema).max(3), posts: z.array(promoPostSchema).max(2) });
export type PromoPlan = z.infer<typeof promoPlanSchema>;

/** Set only when the run is over. passed: no serious remarks; fixed: corrected, but not read again; open: remarks are left; none: the check did not happen. */
export const promoCheckSchema = z.enum(["passed", "fixed", "open", "none"]);
export type PromoCheck = z.infer<typeof promoCheckSchema>;
export const promoErrorSchema = z.enum(["budget", "money", "limit", "failed"]);

/** What a run looks like whatever it was asked for. */
export const promoRunBase = z.strictObject({
  id: z.uuid(), state: z.enum(["working", "ready", "failed"]), step: promoStepSchema, at: z.iso.datetime(), wishes: z.string(), spentUsd: z.number().nonnegative(),
  /** Version of prompts/marketing_team.md the run was made with. */
  skill: z.string(), models: z.array(z.strictObject({ step: promoStepSchema, model: z.string() })), sources: z.array(z.strictObject({ title: z.string(), url: z.string() })),
  check: promoCheckSchema.nullable(), report: z.string(), remarks: z.array(z.string()),
  /** Already moved on, as "topic:0", "video:1" or "course:2". */
  taken: z.array(z.string()), error: promoErrorSchema.nullable(),
});
export type PromoRunBase = z.infer<typeof promoRunBase>;
export const promoRunSchema = promoRunBase.extend({ kind: kindSchema, plan: promoPlanSchema.nullable() });
export type PromoRun = z.infer<typeof promoRunSchema>;
export const promoSchema = z.strictObject({ skill: z.string(), latest: promoRunSchema.nullable(), /** The newest finished plan, when the latest run has none. */ previous: promoRunSchema.nullable() });
export type Promo = z.infer<typeof promoSchema>;

export const startPromoInput = z.strictObject({ wishes: z.string().trim().max(PROMO_WISHES_MAX) });
export const takePromoInput = z.strictObject({ run: z.uuid(), item: z.enum(["topic", "video"]), index: z.int().min(0).max(2) });
