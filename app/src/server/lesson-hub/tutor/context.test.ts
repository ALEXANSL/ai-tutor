import { beforeEach, expect, it, vi } from "vitest";
import { resolveTutorTurn } from "./context";

const { access, actor } = vi.hoisted(() => ({ access: vi.fn(), actor: vi.fn() }));
vi.mock("@/server/decks/access", () => ({ accessibleDeck: access }));
vi.mock("@/server/voice/service", () => ({ voiceActor: actor }));

const deckId = "12345678-1234-4321-8123-abcdef123456";
const turnId = "abcdef12-4321-4321-8123-123456789012";
const target = { kind: "deck", deckId, slide: 1 };
const input = { target, turnId };
function record(topicId: string | null = "topic") {
  return { familyId: "family", appUserId: "viewer", deck: {
    subjectId: "subject", topicId, title: "Урок",
    slides: [{ narration: "other" }, { narration: "Тема", notes: "private" }],
    generated: { plan: { slides: [{ heading: "Вступ" }, { heading: "Приклад", key: "private" }] } },
  } };
}
beforeEach(() => {
  vi.resetAllMocks();
  access.mockResolvedValue(record());
  actor.mockResolvedValue({ child: { id: "child" } });
});

it("projects only the selected narration and public inventory; one-based display", async () => {
  const result = await resolveTutorTurn(input);
  expect(access).toHaveBeenCalledWith(deckId, false);
  expect(actor).toHaveBeenCalledWith("family");
  expect(result?.owner).toEqual({ familyId: "family", appUserId: "viewer", deckId });
  expect(JSON.parse(result!.stepContext)).toEqual({
    title: "Урок", slide: 2, slideCount: 2, narration: "Тема",
    slides: [{ number: 1, heading: "Вступ" }, { number: 2, heading: "Приклад" }],
  });
});

it("keeps one topic selector across slides and canonicalizes replay IDs", async () => {
  const first = await resolveTutorTurn(input);
  const next = await resolveTutorTurn({ turnId: turnId.toUpperCase(), target: { ...target, slide: 0 } });
  expect(first?.thread).toEqual({ familyId: "family", childProfileId: "child", subjectId: "subject", kind: "subject_topic", topicId: "topic" });
  expect(next?.thread).toEqual(first?.thread);
  expect(next?.turnId).toBe(turnId);
  expect(next?.stepContext).not.toBe(first?.stepContext);
});

it("separates topicless decks and users", async () => {
  access.mockResolvedValue(record(null));
  const first = await resolveTutorTurn(input);
  expect(first?.thread).toEqual({ familyId: "family", childProfileId: "child", subjectId: "subject", kind: "deck", deckId });
  expect((await resolveTutorTurn({ ...input, target: { ...target, deckId: turnId } }))?.thread).not.toEqual(first?.thread);
  actor.mockResolvedValue({ child: { id: "another" } });
  expect((await resolveTutorTurn(input))?.thread).not.toEqual(first?.thread);
});

it.each(["familyId", "childProfileId", "thread", "context", "history", "homework", "answerKey", "preview"])("rejects injected %s", async key => {
  expect(await resolveTutorTurn({ ...input, [key]: "x" })).toBeNull();
  expect(await resolveTutorTurn({ ...input, target: { ...target, [key]: "x" } })).toBeNull();
  expect(access).not.toHaveBeenCalled();
});

it("fails closed for stale access, invalid IDs, missing and blank slides", async () => {
  expect(await resolveTutorTurn({ ...input, turnId: "bad" })).toBeNull();
  for (const slide of [-1, 0.5, 2]) expect(await resolveTutorTurn({ ...input, target: { ...target, slide } })).toBeNull();
  const blank = record();
  blank.deck.slides[1]!.narration = " ";
  access.mockResolvedValueOnce(blank);
  expect(await resolveTutorTurn(input)).toBeNull();
  access.mockResolvedValueOnce(null);
  expect(await resolveTutorTurn(input)).toBeNull();
  expect(actor).not.toHaveBeenCalled();
});
