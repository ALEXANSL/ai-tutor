import "server-only";
import { isDeepStrictEqual } from "node:util";
import { voiceTiming } from "./timing";
import { z } from "zod";
import { deckTargetSchema } from "@/lib/lesson-hub/contracts";
import { claimTutorTurn } from "@/server/lesson-hub/tutor/claim";
import type { LessonVoiceContext } from "./lessonContext";
import { forFamily } from "@/server/db/family-scope";
import type { ChildProfileRow } from "@/server/db/types";
import { askTopicChat, getOrCreateTopicChat } from "@/server/lessons/chat";
import { getOrCreateDeckChat } from "@/server/lessons/deckChat";
import { askFriendChat } from "@/server/lessons/friendChat";
import { TUTOR_VOICE } from "@/lib/tutor-voice";
import { isElevenLabsVoiceId } from "@/server/ai/providers/elevenlabs";
import { narrationDeps } from "@/server/lessons/narration";
import { callAudio, transcribeAudio } from "@/server/ai/router";
import { getBudgetState } from "@/server/ai/store";
import { getServerSecret } from "@/server/env";
import { getTutorGender } from "@/server/persona/queries";
import { URGENT_REPLY_UK } from "@/server/safety/urgentReplyUk";
import { lessonVoiceTargetSchema, resolveLessonVoiceTarget } from "./lessonContext";
import { assertLessonVoiceAccess, type LessonVoiceAccess } from "./lessonAccess";
import { createLease, readLease, renewLease, stopLease, claimLease, releaseLease } from "./leases";
import { ensureLessonVoiceConfig } from "./config";
import type { VoiceTurn } from "@/lib/voice";

const deckSession = deckTargetSchema.extend({ contentVersion: z.string().regex(/^[a-f0-9]{64}$/) });
const voiceSelector = z.union([lessonVoiceTargetSchema, deckSession]);
export const voiceSessionCommand = z.union([
  z.object({ target: voiceSelector }).strict(),
  z.object({ id: z.string().uuid(), action: z.enum(["renew", "stop"]) }).strict(),
]);
export type VoiceActor = { familyId: string; child: ChildProfileRow };
export async function voiceActor(familyId: string): Promise<VoiceActor> {
  const { data, error } = await forFamily(familyId).select("child_profile", "*").maybeSingle<ChildProfileRow>();
  if (error || !data) throw new Error("voice_unavailable");
  return { familyId, child: data };
}
async function budgetAllowed(familyId: string, existing = false) {
  const state = await getBudgetState(familyId);
  if (state === "hard_stop" || (state === "budget" && !existing)) throw new Error("voice_budget");
}
function targetFor(raw: Record<string, unknown>) {
  const selector = { ...raw }; delete selector.voiceId;
  delete selector.boundTopicId;
  delete selector.boundSubjectId;
  return voiceSelector.parse(selector);
}
async function contextFor(actor: VoiceActor, raw: Record<string, unknown>): Promise<LessonVoiceContext> {
  const selector = targetFor(raw);
  if (selector.kind !== "deck") return resolveLessonVoiceTarget(actor.familyId, actor.child.id, selector);
  const { contentVersion, ...target } = selector;
  const { resolveDeckLocation } = await import("@/server/lesson-hub/tutor/context");
  const found = await resolveDeckLocation({ target, contentVersion }, actor);
  if (found?.status === "content_changed") throw Error("voice_content_changed");
  if (!found) throw Error("voice_expired");
  const { thread } = found;
  const { subjectId } = thread;
  // A lesson without a topic is bound with `null`: a topic given to it later ends the conversation.
  const topicId = thread.kind === "subject_topic" ? thread.topicId : null;
  if (raw.boundTopicId !== undefined && (raw.boundTopicId !== topicId || raw.boundSubjectId !== subjectId)) throw Error("voice_expired");
  return { subjectId, context: found.stepContext, ...(thread.kind === "deck" ? { deck: { id: thread.deckId, title: thread.title } } : { topicId: thread.topicId }) };
}

async function accessFor(actor: VoiceActor, raw: Record<string, unknown>): Promise<LessonVoiceAccess & { slideContext?: LessonVoiceContext }> {
  const selector = targetFor(raw);
  if (selector.kind !== "deck") return assertLessonVoiceAccess(actor.familyId, actor.child.id, selector);
  if (raw.boundTopicId === undefined || !raw.boundSubjectId) throw Error("voice_expired");
  const slideContext = await contextFor(actor, raw);
  const { subjectId, topicId, deck } = slideContext;
  return { subjectId, topicId, ...(deck ? { deck } : {}), slideContext };
}
export async function manageVoice(actor: VoiceActor, raw: unknown) {
  const command = voiceSessionCommand.parse(raw);
  const scope = forFamily(actor.familyId);
  if ("target" in command) {
    if (!getServerSecret("OPENAI_API_KEY")) throw new Error("voice_unavailable");
    const lesson = await contextFor(actor, command.target);
    await budgetAllowed(actor.familyId);
    await ensureLessonVoiceConfig(actor.familyId);
    const gender = await getTutorGender(actor.familyId, actor.child);
    let voiceId: string = TUTOR_VOICE[gender];
    if (actor.child.tutor_voice_id) {
      const { data } = await scope.select("tutor_voices", "provider,provider_voice_id").eq("id", actor.child.tutor_voice_id).maybeSingle<{ provider: string; provider_voice_id: string }>();
      if (data?.provider === "elevenlabs" && isElevenLabsVoiceId(data.provider_voice_id)) voiceId = data.provider_voice_id;
    }
    // S46: a friend-chat target already names the (ownership-checked by
    // `contextFor` above) chat it belongs to — several now exist per child,
    // so there is no longer a single one to get-or-create.
    const chatId = command.target.kind === "friend"
      ? command.target.chatId
      : lesson.deck ? await getOrCreateDeckChat(actor.familyId, actor.child.id, lesson.subjectId!, lesson.deck)
      : await getOrCreateTopicChat(actor.familyId, actor.child.id, lesson.subjectId!, lesson.topicId!);
    const binding = command.target.kind === "deck" ? { boundTopicId: lesson.topicId ?? null, boundSubjectId: lesson.subjectId } : {};
    const lease = await createLease(scope, actor.child.id, chatId, { ...command.target, ...binding, voiceId });
    return { id: lease.id, expiresAt: lease.expires_at };
  }
  if (command.action === "stop") {
    const lease = await stopLease(scope, actor.child.id, command.id);
    return { id: lease.id, expiresAt: lease.expires_at };
  }
  const current = await readLease(scope, actor.child.id, command.id);
  await Promise.all([accessFor(actor, current.target), budgetAllowed(actor.familyId, true)]);
  const lease = await renewLease(scope, actor.child.id, command.id);
  return { id: lease.id, expiresAt: lease.expires_at };
}
export async function voiceTurn(actor: VoiceActor, id: string, audio: File, turnId?: string, timing = voiceTiming()): Promise<VoiceTurn | { text: "" }> {
  z.string().uuid().parse(id);
  if (!getServerSecret("OPENAI_API_KEY")) throw new Error("voice_unavailable");
  if (!audio.size || audio.size > 1_000_000 || !/^audio\/(webm|mp4|ogg|wav|mpeg)(;|$)/.test(audio.type)) throw new Error("voice_audio");
  const scope = forFamily(actor.familyId);
  const lease = await timing.measure("access", () => claimLease(scope, actor.child.id, id));
  let expectedAccess: LessonVoiceAccess | undefined;
  const active = () => timing.measure("access", async () => {
    // Only read against the already claimed, server-owned target. Each checkpoint
    // must still confirm the live claim, identical target, visibility and budget.
    const [current, access] = await Promise.all([
      readLease(scope, actor.child.id, id),
      accessFor(actor, lease.target),
      budgetAllowed(actor.familyId, true),
    ]);
    if (current.claim !== lease.claim || !isDeepStrictEqual(current.target, lease.target)) throw new Error("voice_expired");
    if (expectedAccess && (access.subjectId !== expectedAccess.subjectId || access.topicId !== expectedAccess.topicId || access.sessionId !== expectedAccess.sessionId)) throw new Error("voice_expired");
    expectedAccess ??= access;
    return access;
  });
  try {
    const access = await active();
    if (lease.target.kind === "deck") {
      const key = z.uuid().parse(turnId);
      if (!await timing.measure("access", () => claimTutorTurn(scope, actor.child.id, key))) throw Error("voice_duplicate");
      await active();
    }
    const ctx = { familyId: actor.familyId, ...(access.sessionId ? { sessionId: access.sessionId } : { ref: { table: "messages", id } }), sessionStartedBeforeBudget: true };
    const transcript = await timing.measure("stt", () => transcribeAudio(audio, ctx));
    if (transcript.audioSeconds > 30) {
      await stopLease(scope, actor.child.id, id);
      throw new Error("voice_audio");
    }
    const text = transcript.result.trim().slice(0, 800);
    if (!text) return { text: "" };
    const currentAccess = await active();
    // Use only this post-STT check's snapshot. Never reuse it across paid stages.
    const lesson = currentAccess.slideContext ?? await timing.measure("context", () => contextFor(actor, lease.target));
    if (lesson.subjectId !== currentAccess.subjectId || lesson.topicId !== currentAccess.topicId || lesson.sessionId !== currentAccess.sessionId
      || lesson.subjectId !== access.subjectId || lesson.topicId !== access.topicId || lesson.sessionId !== access.sessionId) throw new Error("voice_expired");
    const parsedTarget = targetFor(lease.target);
    let message;
    if (parsedTarget.kind === "friend") {
      // US-8.5/S46 "ШІ-друг": no subject/topic to re-hydrate or re-check —
      // the same free-topic path the text chat already uses, in the same
      // named chat the target selected (already ownership-checked above).
      await active();
      message = await timing.measure("reply", () => askFriendChat(actor.familyId, actor.child.id, parsedTarget.chatId, actor.child.nickname ?? "", actor.child.tutor_name ?? "", actor.child.tutor_name_gender, text));
    } else {
      const [gender, { data: subject }, { data: topic }] = await timing.measure("context", () => Promise.all([
        getTutorGender(actor.familyId, actor.child),
        scope.select("subjects", "name_uk").eq("id", lesson.subjectId!).maybeSingle<{ name_uk: string }>(),
        lesson.deck ? { data: { title: lesson.deck.title } } : scope.select("topics", "title").eq("id", lesson.topicId!).maybeSingle<{ title: string }>(),
      ]));
      if (!subject || !topic) throw new Error("voice_expired");
      // Hydration and metadata reads can outlast a stop/navigation. Recheck
      // immediately before starting the paid tutor response.
      await active();
      message = await timing.measure("reply", () => askTopicChat(actor.familyId, actor.child.id, actor.child.nickname ?? "", actor.child.tutor_name ?? "", gender,
        lesson.subjectId!, subject.name_uk, lesson.topicId ?? null, topic.title, text, lesson.sessionId, { voice: true, ...(lesson.deck ? { deck: lesson.deck } : {}), stepContext: lesson.context, ...(lesson.lessonRef ? { lessonRef: lesson.lessonRef } : {}) }));
    }
    const safetyEnd = message.content === URGENT_REPLY_UK;
    try { await active(); }
    catch { return { text, message, audio: null, endConversation: true, endReason: safetyEnd ? "safety" : "inactive" }; }
    let speech = null;
    try {
      speech = (await timing.measure("tts", () => callAudio("voice_reply", { text: message.content, voiceId: String(lease.target.voiceId ?? TUTOR_VOICE.m) }, ctx, narrationDeps()))).result;
    } catch { /* The moderated answer remains in the text transcript. */ }
    // TTS may finish after a stop, navigation, archival or budget change.
    // Never return audio from a turn that no longer has authorization.
    try { await active(); }
    catch { return { text, message, audio: null, endConversation: true, endReason: safetyEnd ? "safety" : "inactive" }; }
    return { text, message, audio: speech, endConversation: safetyEnd || !!message.libraryLink, ...(safetyEnd ? { endReason: "safety" as const } : message.libraryLink ? { endReason: "inactive" as const } : {}) };
  } finally {
    await timing.measure("release", () => releaseLease(scope, actor.child.id, id, lease.claim)).catch(() => {});
  }
}
