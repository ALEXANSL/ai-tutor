"use server";

import { unstable_rethrow } from "next/navigation";
import { missionQuestionInput, missionStepInput, type MissionQuestionReply, type MissionStepReply } from "@/lib/lesson-hub/contracts";
import { accessibleDeck } from "@/server/decks/access";
import { currentRound, missionQuestion, missionStep } from "@/server/lesson-hub/practice";
import { createServiceClient } from "@/server/supabase/clients";

const UNAVAILABLE = { status: "error", message: "Не вдалося відкрити питання. Спробуй ще раз." } as const;
const NOT_SAVED = { status: "error", message: "Не вдалося перевірити відповідь. Спробуй ще раз." } as const;

/** The viewer comes from the session, the questions from the lesson she may open. */
async function missionRound(deckId: string, revision: string) {
  const found = await accessibleDeck(deckId, false, { cached: true });
  const round = found && await currentRound(found.familyId, deckId, found.deck, revision);
  return round ? { round, role: found.role, owner: { familyId: found.familyId, appUserId: found.appUserId, deckId } } : null;
}

/** «Місія Вогника»: one question and the state of the round. Never a key. */
export async function missionQuestionAction(raw: unknown): Promise<MissionQuestionReply> {
  const input = missionQuestionInput.safeParse(raw);
  if (!input.success) return UNAVAILABLE;
  try {
    const found = await missionRound(input.data.deckId, input.data.quizRevision);
    return found ? await missionQuestion(found.owner, found.round, input.data.slotId) : { status: "changed" };
  } catch (error) {
    unstable_rethrow(error);
    console.error("lesson hub mission unavailable", error instanceof Error ? error.message : "unknown");
    return UNAVAILABLE;
  }
}

/** Answer, skip or show the solution. Practice only, no points (Alex 2026-12-22). */
export async function missionStepAction(raw: unknown): Promise<MissionStepReply> {
  const input = missionStepInput.safeParse(raw);
  if (!input.success) return NOT_SAVED;
  try {
    const found = await missionRound(input.data.deckId, input.data.quizRevision);
    if (!found) return { status: "changed" };
    const { reply, recorded } = await missionStep(found.owner, found.round, input.data);
    // The question's own history, as before: the content tools do not delete a question the child has answered.
    if (recorded?.action === "answer" && found.role === "child") {
      await createServiceClient().from("course_v2_question_attempts").insert({ owner_family_id: found.owner.familyId, question_id: recorded.questionId, selected_option_id: recorded.optionId, is_correct: recorded.correct }).then(() => {}, () => {});
    }
    return reply;
  } catch (error) {
    unstable_rethrow(error);
    console.error("lesson hub mission step not saved", error instanceof Error ? error.message : "unknown");
    return NOT_SAVED;
  }
}
