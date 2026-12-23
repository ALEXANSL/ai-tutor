import { z } from "zod";

/** D-251. Identifiers only. Resolve the actor and deck again on each server request. */
export const deckTargetSchema = z.strictObject({
  kind: z.literal("deck"), deckId: z.uuid(), slide: z.int().nonnegative(),
});
export type DeckTarget = z.infer<typeof deckTargetSchema>;

const version = z.string().regex(/^[a-f0-9]{64}$/);
const ms = z.number().nonnegative().max(6 * 3600_000);
/** One stretch of a slide played without a jump; from = to only moves the position. */
const playedStretch = z.strictObject({
  sequence: z.int().positive(), slide: z.int().nonnegative().max(500), fromMs: ms, toMs: ms, rate: z.number().positive().max(16),
}).refine(s => s.toMs >= s.fromMs);
export type PlayedStretch = z.infer<typeof playedStretch>;
export const playbackInput = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("open"), contentVersion: version }),
  z.strictObject({ kind: z.literal("played"), contentVersion: version, sessionId: z.uuid(), stretches: z.array(playedStretch).min(1).max(50) }),
]);
export type PlaybackReply =
  | { status: "open"; sessionId: string; revision: number }
  | { status: "ok"; revision: number; current: boolean }
  | { status: "unknown" };
export const attemptInput = z.strictObject({
  deckId: z.uuid(), contentVersion: version, requestId: z.uuid(), expectedRevision: z.int().nonnegative(),
  quizRevision: version, questionId: z.uuid(), optionId: z.string().trim().min(1).max(200),
});

export interface HubVersions {
  contentVersion: string;
  quizRevision: string;
}
export interface HubStorage extends HubVersions {
  /** Opaque, scoped to the signed-in viewer, deck and narration. Never an access credential. */
  progressKey: string;
}

export type AttemptInput = z.infer<typeof attemptInput>;
