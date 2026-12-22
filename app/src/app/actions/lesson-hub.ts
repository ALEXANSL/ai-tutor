"use server";

import { z } from "zod";
import { requireLessonAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { lessonVoiceTargetSchema } from "@/server/voice/lessonContext";
import { assertLessonVoiceAccess } from "@/server/voice/lessonAccess";
import { voiceActor } from "@/server/voice/service";
import { listChatMessages } from "@/server/lessons/chat";
import type { VoiceTurn } from "@/lib/voice";

export type MissionAnswer =
  | { status: "ok"; correct: boolean; hint?: string; correctOptionId?: string; explanation?: string }
  | { status: "error"; message: string };

/**
 * «Місія Вогника»: a wrong first answer gets only a hint and a second try; the right option and its
 * explanation come after a correct answer or the last try. Practice only, no points (Alex 2026-12-22).
 */
export async function answerMissionAction(raw: { questionId: string; optionId: string; lastTry: boolean }): Promise<MissionAnswer> {
  const { ctx, familyId } = await requireLessonAccess();
  const input = z.object({ questionId: z.uuid(), optionId: z.string().min(1).max(200), lastTry: z.boolean() }).safeParse(raw);
  if (!input.success) return { status: "error", message: "Питання недоступне." };
  const { questionId, optionId, lastTry } = input.data;
  // The key is read with the service role, so the family check on the question itself comes first.
  const { data: question } = await forFamily(familyId).select("course_v2_questions", "id,options").eq("id", questionId).maybeSingle<{ id: string; options: { id: string }[] }>();
  if (!question || !question.options.some(option => option.id === optionId)) return { status: "error", message: "Питання недоступне." };
  const service = createServiceClient();
  const { data: key, error } = await service.from("course_v2_question_keys").select("correct_option_id,explanation_md,hint").eq("question_id", questionId)
    .maybeSingle<{ correct_option_id: string; explanation_md: string; hint: string | null }>();
  if (error || !key) return { status: "error", message: "Це питання зараз не перевірити. Його можна пропустити." };
  const correct = key.correct_option_id === optionId;
  if (ctx.role === "child") {
    await service.from("course_v2_question_attempts").insert({ owner_family_id: familyId, question_id: questionId, selected_option_id: optionId, is_correct: correct }).then(() => {}, () => {});
  }
  if (!correct && !lastTry) return { status: "ok", correct, hint: key.hint?.trim() || "Перечитай питання ще раз і порівняй варіанти." };
  return { status: "ok", correct, correctOptionId: key.correct_option_id, explanation: key.explanation_md };
}

const HISTORY_TURNS = 12;
/** The latest turns of this lesson's one conversation, typed and spoken alike. */
export async function lessonHistoryAction(raw: unknown): Promise<VoiceTurn[]> {
  const { familyId } = await requireLessonAccess();
  const target = lessonVoiceTargetSchema.safeParse(raw);
  if (!target.success) return [];
  try {
    const { child } = await voiceActor(familyId);
    const access = await assertLessonVoiceAccess(familyId, child.id, target.data);
    if (!access.subjectId || !access.topicId) return [];
    const { messages } = await listChatMessages(familyId, child.id, access.subjectId, access.topicId);
    const turns: VoiceTurn[] = [];
    let asked = "";
    for (const message of messages) {
      if (message.author === "child") asked = message.content;
      else if (message.author === "ai") { turns.push({ text: asked, message, audio: null }); asked = ""; }
    }
    return turns.slice(-HISTORY_TURNS);
  } catch { return []; }
}
