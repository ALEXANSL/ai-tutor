"use server";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { MAX_LESSON_QUESTION_CHARS } from "@/lib/lesson-chat";
import { requireLessonAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import { askTopicChat, type ChatMessageView } from "@/server/lessons/chat";
import { validLibraryLink } from "@/server/audiobooks/handoff";
import { voiceActor } from "@/server/voice/service";
import { getTutorGender } from "@/server/persona/queries";
import { resolveDeckLocation, locationSchema } from "@/server/lesson-hub/tutor/context";
import { claimTutorTurn } from "@/server/lesson-hub/tutor/claim";
import { BudgetBlockedError } from "@/server/ai/types";
import { URGENT_REPLY_UK } from "@/server/safety/urgentReplyUk";

const unavailable = { status: "unavailable" } as const;
const question = locationSchema.extend({ turnId: z.uuid(), text: z.string().trim().min(1).max(MAX_LESSON_QUESTION_CHARS) });

async function open(raw: unknown) {
  const { familyId } = await requireLessonAccess();
  const actor = await voiceActor(familyId);
  const result = await resolveDeckLocation(raw, actor);
  if (!result) return unavailable;
  if (result.status !== "ok") return result;
  if (result.thread.kind !== "subject_topic") return { status: "no_topic" } as const;
  return { status: "ok" as const, actor, thread: result.thread, stepContext: result.stepContext };
}

/** Read-only, newest 24 visible messages. No chat creation on page open.
 * Return individual messages so a missing answer cannot shift all later pairs. */
export async function deckHistoryAction(raw: unknown) {
  try {
    const found = await open(raw);
    if (found.status !== "ok") return found;
    const { familyId, childProfileId, subjectId, topicId } = found.thread;
    const scope = forFamily(familyId);
    const { data: chat, error } = await scope.select("chats", "id").eq("kind", "subject_topic")
      .eq("child_profile_id", childProfileId).eq("subject_id", subjectId).eq("topic_id", topicId)
      .maybeSingle<{ id: string }>();
    if (error) return unavailable;
    if (!chat) return { status: "ok" as const, messages: [] as ChatMessageView[] };
    const rows = await scope.select("messages", "id,author,content,created_at,meta")
      .eq("chat_id", chat.id).in("author", ["child", "ai"])
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(24)
      .returns<{ id: string; author: "child" | "ai"; content: string; created_at: string; meta?: { libraryLink?: unknown } }[]>();
    if (rows.error || !rows.data) return unavailable;
    return { status: "ok" as const, messages: rows.data.reverse().map(m => ({
      id: m.id, author: m.author, content: m.content, createdAt: m.created_at,
      ...(m.author === "ai" && validLibraryLink(m.meta?.libraryLink) ? { libraryLink: m.meta!.libraryLink } : {}),
    })) };
  } catch (error) {
    unstable_rethrow(error);
    return unavailable;
  }
}

export async function deckQuestionAction(raw: unknown) {
  const parsed = question.safeParse(raw);
  if (!parsed.success) return unavailable;
  const { target, contentVersion, turnId, text } = parsed.data;
  try {
    const found = await open({ target, contentVersion });
    if (found.status !== "ok") return found;
    const { actor: { familyId, child }, thread: { subjectId, topicId } } = found;
    const scope = forFamily(familyId);
    const [gender, subject, topic] = await Promise.all([
      getTutorGender(familyId, child),
      scope.select("subjects", "name_uk").eq("id", subjectId).maybeSingle<{ name_uk: string }>(),
      scope.select("topics", "title").eq("id", topicId).eq("subject_id", subjectId).maybeSingle<{ title: string }>(),
    ]);
    if (!subject.data || !topic.data || subject.error || topic.error) return unavailable;
    if (!await claimTutorTurn(scope, child.id, turnId)) return { status: "already_received" } as const;
    // From here on the turn is spent: a failure is not "no access", and waiting for an answer is pointless.
    const message = await askTopicChat(familyId, child.id, child.nickname ?? "", child.tutor_name ?? "", gender,
      subjectId, subject.data.name_uk, topicId, topic.data.title, text, undefined, { requireTranscript: true, stepContext: found.stepContext })
      .catch((error: unknown) => { console.error("deck_question_not_answered", { errorType: error instanceof Error ? error.name : "UnknownError" }); return error instanceof BudgetBlockedError ? "budget" as const : null; });
    if (!message || message === "budget") return { status: "not_answered" as const, ...(message ? { reason: message } : {}) };
    return { status: "ok" as const, message, endConversation: message.content === URGENT_REPLY_UK || !!message.libraryLink };
  } catch (error) {
    unstable_rethrow(error);
    return unavailable;
  }
}
