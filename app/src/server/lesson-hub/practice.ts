import "server-only";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import type { MissionFailure, MissionQuestionReply, MissionSlot, MissionStepInput, MissionStepReply } from "@/lib/lesson-hub/contracts";
import { answer, currentQuestion, newSlot, reveal, skip, slotStatus, type QuestionKey, type RoundSlot, type SlotState } from "@/lib/lesson-hub/quiz";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { ttlCache } from "@/server/cache/ttl";
import type { FamilyScope } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { deckQuestions } from "./load";
import { readRound, recordStep, type HubOwner, type StoredStep } from "./store";
import { quizRevision } from "./versions";

/** Child Hub T8: «Місія Вогника» is graded and remembered here. The browser gets one question at a time. */
interface HubQuestion { questionId: string; options: CourseV2QuestionView["options"]; view: CourseV2QuestionView }
export interface Round { quizRevision: string; slots: RoundSlot<HubQuestion>[]; keys: ReadonlyMap<string, QuestionKey> }
const DEFAULT_HINT = "Перечитай питання ще раз і порівняй варіанти.";
const CHANGED: MissionFailure = { status: "changed" };

/** The questions must already belong to the viewer's family: their keys are read with the service role.
 * A question that cannot be graded is left out instead of becoming a dead end. Null when none is left. */
export async function buildRound(questions: readonly CourseV2QuestionView[]): Promise<Round | null> {
  if (!questions.length) return null;
  const { data, error } = await createServiceClient().from("course_v2_question_keys").select("question_id,correct_option_id,explanation_md,hint")
    .in("question_id", questions.map(q => q.id)).returns<{ question_id: string; correct_option_id: string; explanation_md: string; hint: string | null }[]>();
  if (error) throw new Error(`lesson hub: reading the keys failed (${error.code})`);
  const keys = new Map((data ?? []).map(row => [row.question_id,
    { correctOptionId: row.correct_option_id, hint: row.hint?.trim() || DEFAULT_HINT, wrong: {}, solution: row.explanation_md } satisfies QuestionKey]));
  const usable = questions.filter(q => q.options.some(o => o.id === keys.get(q.id)?.correctOptionId));
  if (!usable.length) return null;
  return { quizRevision: quizRevision(usable, id => keys.get(id)!.correctOptionId), slots: usable.map(view => ({ slotId: view.id, question: { questionId: view.id, options: view.options, view } })), keys };
}

/** One round is a few answers long. Kept per version of the questions, so an entry never grades
 * a newer page; a failed read is not kept. */
const rounds = ttlCache<Round | null>(60_000);
/** Null when the page shows an older version of the questions. */
export async function currentRound(familyId: string, deckId: string, deck: NarratedDeck, revision: string): Promise<Round | null> {
  const round = await rounds.get(`${familyId}:${deckId}:${revision}`, async () => buildRound(await deckQuestions(familyId, deck)));
  return round?.quizRevision === revision ? round : null;
}

export async function missionSlots(owner: HubOwner, round: Round, scope?: FamilyScope): Promise<MissionSlot[]> {
  const states = await readRound(owner, round.quizRevision, scope);
  return round.slots.map(({ slotId }) => ({ slotId, status: slotStatus(states[slotId]) }));
}

const solutionOf = (key: QuestionKey) => ({ optionId: key.correctOptionId, explanation: key.solution });
const UNFINISHED = ["new", "open", "skipped"];

export async function missionQuestion(owner: HubOwner, round: Round, slotId?: string, scope?: FamilyScope): Promise<MissionQuestionReply> {
  const states = await readRound(owner, round.quizRevision, scope);
  const slots = round.slots.map(slot => ({ slotId: slot.slotId, status: slotStatus(states[slot.slotId]) }));
  const wanted = slotId ?? slots.find(s => UNFINISHED.includes(s.status))?.slotId;
  if (wanted === undefined) return { status: "ok", slots, question: null };
  const slot = round.slots.find(s => s.slotId === wanted);
  if (!slot) return CHANGED;
  const state = states[wanted] ?? newSlot, question = currentQuestion(slot, state), key = round.keys.get(question.questionId)!;
  return { status: "ok", slots, question: { slotId: wanted, question: question.view,
    ...(state.revealed ? { solution: solutionOf(key) } : state.misses && !state.mastered ? { hint: key.hint, ...(state.misses >= 2 ? { offerReview: true } : {}) } : {}) } };
}

/** What she sees after a step. Read from the saved step, so a repeated request gets the same reply. */
function replyTo({ slotId, action, optionId, correct, state }: StoredStep, key: QuestionKey): MissionStepReply {
  return { status: "ok", slot: { slotId, status: slotStatus(state) }, correct, offerReview: correct === false && state.misses >= 2,
    ...(correct || action === "reveal" ? { solution: solutionOf(key) } : correct === false ? { hint: key.wrong[optionId!] ?? key.hint } : {}) };
}

export async function missionStep(owner: HubOwner, round: Round, input: MissionStepInput, scope?: FamilyScope): Promise<{ reply: MissionStepReply; recorded: StoredStep | null }> {
  const slot = round.slots.find(s => s.slotId === input.slotId), key = round.keys.get(input.questionId);
  if (!slot || !key) return { reply: CHANGED, recorded: null };
  const { requestId, slotId, questionId, action } = input;
  const decide = (state: SlotState = newSlot): { state: SlotState; correct?: boolean } | null => {
    if (input.action === "answer") return answer(slot, state, questionId, input.optionId, key);
    if (currentQuestion(slot, state).questionId !== questionId) return null;
    return { state: input.action === "skip" ? skip(state) : reveal(state) };
  };
  const result = await recordStep(owner, round.quizRevision, { requestId, slotId, questionId, action, ...(input.action === "answer" ? { optionId: input.optionId } : {}) }, decide, scope);
  if (result.status !== "ok") return { reply: { status: "error", message: "Ця відповідь не підходить до питання. Обери ще раз." }, recorded: null };
  return { reply: replyTo(result.step, key), recorded: result.replayed ? null : result.step };
}
