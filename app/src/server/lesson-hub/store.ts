import "server-only";
import { isDeepStrictEqual } from "node:util";
import { forFamily, type FamilyScope } from "@/server/db/family-scope";
import type { HubState } from "@/lib/lesson-hub/coverage";
import type { SlotState, SlotStates } from "@/lib/lesson-hub/quiz";

/** Child Hub T5. `familyId` and `appUserId` come from the session and `deckId` from
 * `accessibleDeck`, never from the request. Storage only: access is checked by the caller. */
export interface HubOwner { familyId: string; appUserId: string; deckId: string }

const PROGRESS = "lesson_hub_progress";
const ATTEMPTS = "lesson_hub_attempts";
const TRIES = 5;
const DUPLICATE = "23505";
const MAX_SEQ = 2_147_483_647;

const fail = (what: string, error: { code?: string } | null): never => {
  throw new Error(`lesson hub: ${what} failed (${error?.code ?? "unknown"})`);
};
const scopeOf = (owner: HubOwner, scope?: FamilyScope) => {
  if (!owner.appUserId || !owner.deckId) throw new Error("lesson hub: owner is required");
  return scope ?? forFamily(owner.familyId);
};

export interface StoredProgress { contentVersion: string; state: HubState; revision: number }

/** This version's progress, or the latest one of an earlier version to carry over from. */
export async function readProgress(owner: HubOwner, contentVersion: string, scope?: FamilyScope): Promise<{ current: StoredProgress | null; earlier: StoredProgress | null }> {
  const { data, error } = await scopeOf(owner, scope).select(PROGRESS, "content_version,state,revision")
    .eq("app_user_id", owner.appUserId).eq("deck_id", owner.deckId).order("updated_at", { ascending: false })
    .returns<{ content_version: string; state: HubState; revision: number }[]>();
  if (error) fail("reading progress", error);
  const rows = (data ?? []).map(row => ({ contentVersion: row.content_version, state: row.state, revision: row.revision }));
  return { current: rows.find(row => row.contentVersion === contentVersion) ?? null, earlier: rows.find(row => row.contentVersion !== contentVersion) ?? null };
}

/** Null when somebody else has saved since `expectedRevision` (0 means "nothing is stored yet"). */
async function saveProgress(owner: HubOwner, contentVersion: string, state: HubState, expectedRevision: number, scope?: FamilyScope): Promise<StoredProgress | null> {
  const db = scopeOf(owner, scope);
  if (expectedRevision === 0) {
    const { error } = await db.insert(PROGRESS, { app_user_id: owner.appUserId, deck_id: owner.deckId, content_version: contentVersion, state });
    if (error && error.code !== DUPLICATE) fail("saving progress", error);
    return error ? null : { contentVersion, state, revision: 1 };
  }
  const { data, error } = await db.update(PROGRESS, { state, revision: expectedRevision + 1 })
    .eq("app_user_id", owner.appUserId).eq("deck_id", owner.deckId).eq("content_version", contentVersion).eq("revision", expectedRevision)
    .select("revision").returns<{ revision: number }[]>();
  if (error) fail("saving progress", error);
  return data?.length ? { contentVersion, state, revision: expectedRevision + 1 } : null;
}

/** Applies a pure change to the newest state, again if another tab was faster. Returning the state it
 * was given (or null) writes nothing. */
export async function updateProgress(owner: HubOwner, contentVersion: string,
  change: (current: HubState | null, earlier: StoredProgress | null) => HubState | null, scope?: FamilyScope): Promise<StoredProgress | null> {
  for (let i = 0; i < TRIES; i++) {
    const { current, earlier } = await readProgress(owner, contentVersion, scope);
    const next = change(current?.state ?? null, earlier);
    if (!next || next === current?.state) return current;
    const saved = await saveProgress(owner, contentVersion, next, current?.revision ?? 0, scope);
    if (saved) return saved;
  }
  throw new Error("lesson hub: progress is busy");
}

export type RoundAction = "answer" | "skip" | "reveal" | "spare";
export interface RoundStep { requestId: string; slotId: string; questionId: string; action: RoundAction; optionId?: string }
export interface StoredStep extends RoundStep { seq: number; correct: boolean | null; state: SlotState }
export type StepResult =
  | { status: "ok"; replayed: boolean; step: StoredStep }
  /** The same request id came with other content. */
  | { status: "request_reused" }
  /** The rules refused the step, for example the question is not on screen. */
  | { status: "refused" };

interface AttemptRow { seq: number; request_id: string; slot_id: string; question_id: string; action: RoundAction; option_id: string | null; correct: boolean | null; state: SlotState; deck_id: string; quiz_revision: string }
const COLUMNS = "seq,request_id,slot_id,question_id,action,option_id,correct,state,deck_id,quiz_revision";
const stepOf = (row: AttemptRow): StoredStep => ({
  seq: row.seq, requestId: row.request_id, slotId: row.slot_id, questionId: row.question_id, action: row.action,
  ...(row.option_id === null ? {} : { optionId: row.option_id }), correct: row.correct, state: row.state,
});

/** The newest step of every slot. Another version of the questions is another round. */
async function lastSteps(owner: HubOwner, quizRevision: string, scope?: FamilyScope) {
  const latest = new Map<string, AttemptRow>();
  let newest = 0;
  // A response is cut at the row limit of the API, so read on from the last row until the first step.
  for (let before = MAX_SEQ; before > 1;) {
    const { data, error } = await scopeOf(owner, scope).select(ATTEMPTS, COLUMNS)
      .eq("app_user_id", owner.appUserId).eq("deck_id", owner.deckId).eq("quiz_revision", quizRevision)
      .lt("seq", before).order("seq", { ascending: false }).returns<AttemptRow[]>();
    if (error) fail("reading the round", error);
    if (!data?.length) break;
    newest ||= data[0]!.seq;
    for (const row of data) if (!latest.has(row.slot_id)) latest.set(row.slot_id, row);
    before = data[data.length - 1]!.seq;
  }
  return { seq: newest, latest };
}

export async function readRound(owner: HubOwner, quizRevision: string, scope?: FamilyScope): Promise<SlotStates> {
  const { latest } = await lastSteps(owner, quizRevision, scope);
  return Object.fromEntries([...latest].map(([slotId, row]) => [slotId, row.state]));
}

/** Records one step exactly once. `decide` is pure and may run again when two steps meet. */
export async function recordStep(owner: HubOwner, quizRevision: string, input: RoundStep,
  decide: (state: SlotState | undefined) => { state: SlotState; correct?: boolean } | null, scope?: FamilyScope): Promise<StepResult> {
  const db = scopeOf(owner, scope);
  const recorded = async (): Promise<StepResult | null> => {
    const { data: known, error } = await db.select(ATTEMPTS, COLUMNS).eq("app_user_id", owner.appUserId).eq("request_id", input.requestId).maybeSingle<AttemptRow>();
    if (error) fail("reading the step", error);
    if (!known) return null;
    const { requestId, slotId, questionId, action, optionId } = stepOf(known);
    const same = known.deck_id === owner.deckId && known.quiz_revision === quizRevision
      && isDeepStrictEqual([requestId, slotId, questionId, action, optionId], [input.requestId, input.slotId, input.questionId, input.action, input.optionId]);
    return same ? { status: "ok", replayed: true, step: stepOf(known) } : { status: "request_reused" };
  };
  for (let i = 0; i < TRIES; i++) {
    const before = await recorded();
    if (before) return before;
    const { seq, latest } = await lastSteps(owner, quizRevision, scope);
    const next = decide(latest.get(input.slotId)?.state);
    // The rules may refuse only because the twin of this request has just been saved.
    if (!next) return (await recorded()) ?? { status: "refused" };
    const step: StoredStep = { ...input, seq: seq + 1, correct: next.correct ?? null, state: next.state };
    const { error: refused } = await db.insert(ATTEMPTS, {
      app_user_id: owner.appUserId, deck_id: owner.deckId, quiz_revision: quizRevision, seq: step.seq, request_id: input.requestId,
      slot_id: input.slotId, question_id: input.questionId, action: input.action, option_id: input.optionId ?? null, correct: step.correct, state: step.state,
    });
    if (!refused) return { status: "ok", replayed: false, step };
    // The same request or another tab was faster: look again.
    if (refused.code !== DUPLICATE) fail("saving the step", refused);
  }
  throw new Error("lesson hub: the round is busy");
}
