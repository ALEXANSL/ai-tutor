import { z } from "zod";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import type { SlotStatus } from "./quiz";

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
const round = { deckId: z.uuid(), quizRevision: version };
const slotId = z.string().min(1).max(200);
/** Without a slot: the first unfinished question of the round. */
export const missionQuestionInput = z.strictObject({ ...round, slotId: slotId.optional() });
/** `requestId` makes a repeated send harmless. The result is never supplied by the browser. */
const step = { ...round, requestId: z.uuid(), slotId, questionId: z.string().min(1).max(200) };
export const missionStepInput = z.discriminatedUnion("action", [
  z.strictObject({ ...step, action: z.literal("answer"), optionId: z.string().min(1).max(200) }),
  z.strictObject({ ...step, action: z.literal("skip") }),
  z.strictObject({ ...step, action: z.literal("reveal") }),
]);
export type MissionStepInput = z.infer<typeof missionStepInput>;

export interface MissionSlot { slotId: string; status: SlotStatus }
export interface MissionSolution { optionId: string; explanation: string }
/** The one question on screen. The solution is here only after she has asked for it. */
export interface MissionQuestion { slotId: string; question: CourseV2QuestionView; hint?: string; solution?: MissionSolution; offerReview?: boolean }
export type MissionFailure = { status: "changed" } | { status: "error"; message: string };
export type MissionQuestionReply = { status: "ok"; slots: MissionSlot[]; question: MissionQuestion | null } | MissionFailure;
export type MissionStepReply =
  | { status: "ok"; slot: MissionSlot; correct: boolean | null; hint?: string; solution?: MissionSolution; offerReview: boolean }
  | MissionFailure;

export interface HubVersions {
  contentVersion: string;
  quizRevision: string;
}
export interface HubStorage extends HubVersions {
  /** Opaque, scoped to the signed-in viewer, deck and narration. Never an access credential. */
  progressKey: string;
  /** The same scope without the narration: her unsent question outlives an update of the lesson. */
  draftKey: string;
}
