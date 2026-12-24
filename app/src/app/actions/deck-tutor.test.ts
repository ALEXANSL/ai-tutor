import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({
  locate: vi.fn(), reserve: vi.fn(), ask: vi.fn(), select: vi.fn(), eq: vi.fn(), rows: vi.fn(), ready: vi.fn(), chat: vi.fn(),
}));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireLessonAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/voice/service", () => ({ voiceActor: async () => ({ familyId: "family", child: { id: "child" } }) }));
vi.mock("@/server/persona/queries", () => ({ getTutorGender: async () => "f" }));
vi.mock("@/server/lessons/chat", () => ({ askTopicChat: f.ask }));
vi.mock("@/server/lessons/deckChat", () => ({ deckChatAvailable: f.ready, findDeckChat: f.chat }));
vi.mock("@/server/audiobooks/handoff", () => ({ validLibraryLink: () => false }));
vi.mock("@/server/lesson-hub/tutor/claim", () => ({ claimTutorTurn: f.reserve }));
vi.mock("@/server/lesson-hub/tutor/context", async () => {
  const { z } = await import("zod");
  const { deckTargetSchema } = await import("@/lib/lesson-hub/contracts");
  return { resolveDeckLocation: f.locate, locationSchema: z.strictObject({ target: deckTargetSchema, contentVersion: z.string() }) };
});
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ select: f.select }) }));
import { BudgetBlockedError } from "@/server/ai/types";
import { deckHistoryAction, deckQuestionAction } from "./deck-tutor";

const id = "abcdef12-4321-4321-8123-123456789012";
const location = { target: { kind: "deck", deckId: id, slide: 0 }, contentVersion: "a".repeat(64) };
const input = { ...location, text: "Поясни", turnId: id };
beforeEach(() => {
  vi.resetAllMocks();
  f.locate.mockResolvedValue({ status: "ok", thread: { kind: "subject_topic", familyId: "family", childProfileId: "child", subjectId: "subject", topicId: "topic" }, stepContext: "Slide one" });
  f.select.mockImplementation((table: string) => {
    const data = table === "topics" ? { title: "Topic" } : table === "subjects" ? { name_uk: "Subject" } : { id: "chat" };
    const chain = { eq: f.eq, in: () => chain, order: () => chain, limit: () => chain, returns: f.rows, maybeSingle: async () => ({ data }) };
    f.eq.mockReturnThis();
    return chain;
  });
  f.reserve.mockResolvedValue(true);
  f.ask.mockResolvedValue({ id: "reply", content: "ok" });
});
it("uses the same authorized topic and avoids a second call on retry", async () => {
  expect((await deckQuestionAction(input)).status).toBe("ok");
  expect(f.ask.mock.calls[0]!.at(-1)).toEqual({ requireTranscript: true, stepContext: "Slide one" });
  f.reserve.mockResolvedValue(false);
  expect((await deckQuestionAction(input)).status).toBe("already_received");
  expect(f.ask).toHaveBeenCalledTimes(1);
});
it("tells a spent turn without an answer from having no access", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  f.ask.mockRejectedValueOnce(new Error("provider")).mockRejectedValueOnce(new BudgetBlockedError("hard_stop", "tutor_chat"));
  expect(await deckQuestionAction(input)).toEqual({ status: "not_answered" });
  expect(await deckQuestionAction(input)).toEqual({ status: "not_answered", reason: "budget" });
});
it("never accepts client context or sends questions to a fallback chat", async () => {
  expect((await deckQuestionAction({ ...input, history: [] })).status).toBe("unavailable");
  f.locate.mockResolvedValueOnce({ status: "ok", thread: { kind: "deck" } });
  expect((await deckQuestionAction(input)).status).toBe("no_topic");
  f.locate.mockResolvedValueOnce({ status: "content_changed" });
  expect((await deckHistoryAction(location)).status).toBe("content_changed");
  expect(f.select).not.toHaveBeenCalled();
  expect(f.ask).not.toHaveBeenCalled();
});
it("talks about a lesson without a topic in that lesson's own chat", async () => {
  f.ready.mockResolvedValue(true); f.chat.mockResolvedValue("deck-chat"); f.rows.mockResolvedValue({ data: [] });
  f.locate.mockResolvedValue({ status: "ok", thread: { kind: "deck", familyId: "family", childProfileId: "child", subjectId: "subject", deckId: id, title: "Космос" }, stepContext: "Slide one" });
  expect((await deckQuestionAction(input)).status).toBe("ok");
  expect(f.ask.mock.calls[0]!.slice(5)).toEqual(["subject", "Subject", null, "Космос", "Поясни", undefined, { requireTranscript: true, deck: { id, title: "Космос" }, stepContext: "Slide one" }]);
  expect((await deckHistoryAction(location)).status).toBe("ok");
  expect(f.chat).toHaveBeenCalledWith("family", "child", id); expect(f.eq).toHaveBeenCalledWith("chat_id", "deck-chat");
});
it("returns authorized messages in chronological order without raw metadata", async () => {
  f.rows.mockResolvedValue({ data: [
    { id: "b", author: "ai", content: "Answer", created_at: "2", meta: { private: true } },
    { id: "a", author: "child", content: "Question", created_at: "1" },
  ] });
  const result = await deckHistoryAction(location);
  expect(f.eq).toHaveBeenCalledWith("child_profile_id", "child");
  expect(f.eq).toHaveBeenCalledWith("topic_id", "topic");
  expect(f.eq).toHaveBeenCalledWith("chat_id", "chat");
  expect(result).toEqual({ status: "ok", messages: [
    { id: "a", author: "child", content: "Question", createdAt: "1" },
    { id: "b", author: "ai", content: "Answer", createdAt: "2" },
  ] });
  expect(f.reserve).not.toHaveBeenCalled();
});
