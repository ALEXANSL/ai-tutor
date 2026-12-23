import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ found: null as unknown, round: vi.fn(), question: vi.fn(), step: vi.fn(), insert: vi.fn(), messages: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireLessonAccess: async () => ({ familyId: "family" }) }));
vi.mock("@/server/decks/access", () => ({ accessibleDeck: async () => f.found }));
vi.mock("@/server/lesson-hub/practice", () => ({ currentRound: f.round, missionQuestion: f.question, missionStep: f.step }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ from: () => ({ insert: f.insert }) }) }));
vi.mock("@/server/voice/lessonAccess", () => ({ assertLessonVoiceAccess: async () => ({ subjectId: "s", topicId: "t" }) }));
vi.mock("@/server/voice/service", () => ({ voiceActor: async () => ({ child: { id: "child" } }) }));
vi.mock("@/server/lessons/chat", () => ({ listChatMessages: f.messages }));
import { lessonHistoryAction, missionQuestionAction, missionStepAction } from "./lesson-hub";
const questionId = "11111111-1111-4111-8111-111111111111";
const page = { deckId: questionId, quizRevision: "a".repeat(64) };
const step = { ...page, requestId: questionId, slotId: questionId, questionId, action: "answer", optionId: "a" };
const viewer = (role: string) => ({ familyId: "family", appUserId: "viewer", role, deck: {} });
beforeEach(() => {
  vi.clearAllMocks(); f.insert.mockResolvedValue({ error: null }); f.found = viewer("child");
  f.round.mockResolvedValue({}); f.step.mockResolvedValue({ reply: { status: "ok" }, recorded: { action: "answer", questionId, optionId: "a", correct: true } });
});

it("takes the viewer from the session and refuses anything else the browser claims", async () => {
  await missionQuestionAction(page);
  expect(f.question).toHaveBeenCalledWith({ familyId: "family", appUserId: "viewer", deckId: questionId }, {}, undefined);
  for (const extra of [{ correct: true }, { appUserId: "other" }, { familyId: "other" }]) expect((await missionStepAction({ ...step, ...extra })).status).toBe("error");
  expect(f.step).not.toHaveBeenCalled();
});
it("adds the child's answer to the question's history once, a parent's never", async () => {
  await missionStepAction(step);
  expect(f.insert).toHaveBeenCalledTimes(1);
  f.found = viewer("parent"); await missionStepAction(step);
  f.found = viewer("child"); f.step.mockResolvedValue({ reply: { status: "ok" }, recorded: null }); await missionStepAction(step);
  expect(f.insert).toHaveBeenCalledTimes(1);
});
it("opens nothing for a lesson she may not see, and fails in words", async () => {
  f.found = null;
  expect(await missionQuestionAction(page)).toEqual({ status: "changed" });
  expect(await missionStepAction(step)).toEqual({ status: "changed" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  f.found = viewer("child"); f.step.mockRejectedValue(new Error("db"));
  expect((await missionStepAction(step)).status).toBe("error");
});
it("pairs questions with answers for the history", async () => {
  f.messages.mockResolvedValue({ messages: [{ id: "1", author: "child", content: "Чому?" }, { id: "2", author: "ai", content: "Тому." }] });
  expect(await lessonHistoryAction({ kind: "chapter", lessonId: questionId, stepId: "step1" })).toMatchObject([{ text: "Чому?", message: { id: "2" } }]);
  expect(await lessonHistoryAction({ kind: "nope" })).toEqual([]);
});
