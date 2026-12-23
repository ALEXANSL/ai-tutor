import { z } from "zod";

/** D-251. Identifiers only. Resolve the actor and deck again on each server request. */
export const deckTargetSchema = z.strictObject({
  kind: z.literal("deck"), deckId: z.uuid(), slide: z.int().nonnegative(),
});
export type DeckTarget = z.infer<typeof deckTargetSchema>;

const version = z.string().regex(/^[a-f0-9]{64}$/);
export const positionInput = z.strictObject({
  deckId: z.uuid(), contentVersion: version, slide: z.int().nonnegative(),
  requestId: z.uuid(), expectedRevision: z.int().nonnegative(),
});
export const attemptInput = positionInput.omit({ slide: true }).extend({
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

export type PositionInput = z.infer<typeof positionInput>;
export type AttemptInput = z.infer<typeof attemptInput>;
