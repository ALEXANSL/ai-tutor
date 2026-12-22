import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ role: "child", question: null as unknown, key: null as unknown, insert: vi.fn(), messages: vi.fn(), scope: vi.fn() }));
const chain = (data: () => unknown) => { const q: Record<string, unknown> = {}; q.eq = () => q; q.maybeSingle = async () => ({ data: data(), error: null }); return q; };
vi.mock("@/server/auth/guards", () => ({ requireLessonAccess: async () => ({ ctx: { role: f.role }, familyId: "family" }) }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: (id: string) => { f.scope(id); return { select: () => chain(() => f.question) }; } }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ select: () => chain(() => f.key), insert: f.insert }) }) }));
vi.mock("@/server/voice/lessonAccess", () => ({ assertLessonVoiceAccess: async () => ({ subjectId: "s", topicId: "t" }) }));
vi.mock("@/server/voice/service", () => ({ voiceActor: async () => ({ child: { id: "child" } }) }));
vi.mock("@/server/lessons/chat", () => ({ listChatMessages: f.messages }));
import { answerMissionAction, lessonHistoryAction } from "./lesson-hub";
const questionId = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  vi.clearAllMocks(); f.role = "child"; f.insert.mockResolvedValue({ error: null });
  f.question = { id: questionId, options: [{ id: "a" }, { id: "b" }] };
  f.key = { correct_option_id: "a", explanation_md: "Бо так.", hint: "Подумай." };
});

it("keeps the answer secret after the first mistake and explains after the last", async () => {
  expect(await answerMissionAction({ questionId, optionId: "b", lastTry: false })).toEqual({ status: "ok", correct: false, hint: "Подумай." });
  expect(await answerMissionAction({ questionId, optionId: "b", lastTry: true })).toEqual({ status: "ok", correct: false, correctOptionId: "a", explanation: "Бо так." });
  expect(await answerMissionAction({ questionId, optionId: "a", lastTry: false })).toMatchObject({ correct: true, correctOptionId: "a" });
  expect(f.insert).toHaveBeenCalledTimes(3);
  expect(f.scope).toHaveBeenCalledWith("family");
});
it("does not write a parent's tries into the child's attempts", async () => {
  f.role = "parent";
  await answerMissionAction({ questionId, optionId: "a", lastTry: false });
  expect(f.insert).not.toHaveBeenCalled();
});
it("refuses another family's question and an unknown option", async () => {
  expect((await answerMissionAction({ questionId, optionId: "z", lastTry: true })).status).toBe("error");
  f.question = null;
  expect((await answerMissionAction({ questionId, optionId: "a", lastTry: true })).status).toBe("error");
  expect(f.insert).not.toHaveBeenCalled();
});
it("pairs questions with answers for the history", async () => {
  f.messages.mockResolvedValue({ messages: [{ id: "1", author: "child", content: "Чому?" }, { id: "2", author: "ai", content: "Тому." }] });
  expect(await lessonHistoryAction({ kind: "chapter", lessonId: questionId, stepId: "step1" })).toMatchObject([{ text: "Чому?", message: { id: "2" } }]);
  expect(await lessonHistoryAction({ kind: "nope" })).toEqual([]);
});
