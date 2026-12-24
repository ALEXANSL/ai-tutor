import { beforeEach, expect, it, vi } from "vitest";
import { deckContent } from "../versions";
import { resolveTutorTurn } from "./context";

const { access, actor, publications } = vi.hoisted(() => ({ access: vi.fn(), actor: vi.fn(), publications: vi.fn() }));
vi.mock("@/server/subjects/queries", () => ({ getSubjectDetail: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => { const query: Record<string, unknown> = {}; for (const name of ["select", "eq", "order", "range"]) query[name] = () => query; query.returns = publications; return query; } }));
vi.mock("@/server/decks/access", () => ({ accessibleDeck: access }));
vi.mock("@/server/voice/service", () => ({ voiceActor: actor }));

const deckId = "12345678-1234-4321-8123-abcdef123456";
const turnId = "abcdef12-4321-4321-8123-123456789012";
const target = { kind: "deck", deckId, slide: 1 };
const input = { target, turnId, contentVersion: deckContent(record().deck.slides).contentVersion };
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
  publications.mockResolvedValue({ data: [], error: null });
  actor.mockResolvedValue({ child: { id: "child" } });
});

it("projects only the selected narration and public inventory; one-based display", async () => {
  const result = await resolveTutorTurn(input);
  expect(access).toHaveBeenCalledWith(deckId, false, { reuseBody: true });
  expect(actor).toHaveBeenCalledWith("family");
  if (result?.status !== "ok") throw Error("expected context");
  expect(result.owner).toEqual({ familyId: "family", appUserId: "viewer", deckId });
  expect(JSON.parse(result.stepContext)).toEqual({
    imageNotice: expect.stringContaining("Не вигадуй"),
    title: "Урок", slide: 2, slideCount: 2, narration: "Тема",
    slides: [{ number: 1, heading: "Вступ" }, { number: 2, heading: "Приклад" }],
  });
});

it("keeps one topic selector across slides and canonicalizes replay IDs", async () => {
  const first = await resolveTutorTurn(input);
  const next = await resolveTutorTurn({ ...input, turnId: turnId.toUpperCase(), target: { ...target, slide: 0 } });
  if (first?.status !== "ok" || next?.status !== "ok") throw Error("expected context");
  expect(first.thread).toEqual({ familyId: "family", childProfileId: "child", subjectId: "subject", kind: "subject_topic", topicId: "topic" });
  expect(next?.thread).toEqual(first?.thread);
  expect(next?.turnId).toBe(turnId);
  expect(next?.stepContext).not.toBe(first?.stepContext);
});

it("separates topicless decks and users", async () => {
  access.mockResolvedValue(record(null));
  const first = await resolveTutorTurn(input);
  if (first?.status !== "ok") throw Error("expected context");
  expect(first.thread).toEqual({ familyId: "family", childProfileId: "child", subjectId: "subject", kind: "deck", deckId, title: "Урок" });
  const other = await resolveTutorTurn({ ...input, target: { ...target, deckId: turnId } });
  if (other?.status !== "ok") throw Error("expected context");
  expect(other.thread).not.toEqual(first.thread);
  actor.mockResolvedValue({ child: { id: "another" } });
  const switched = await resolveTutorTurn(input);
  if (switched?.status !== "ok") throw Error("expected context");
  expect(switched.thread).not.toEqual(first.thread);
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
  expect(await resolveTutorTurn({ ...input, contentVersion: deckContent(blank.deck.slides).contentVersion })).toBeNull();
  access.mockResolvedValueOnce(null);
  expect(await resolveTutorTurn(input)).toBeNull();
  expect(actor).not.toHaveBeenCalled();
});

it("rejects a stale index before resolving a profile, including when the slide was removed", async () => {
  const changed = record();
  changed.deck.slides.reverse();
  access.mockResolvedValue(changed);
  expect(await resolveTutorTurn(input)).toEqual({ status: "content_changed" });
  changed.deck.slides.pop();
  expect(await resolveTutorTurn(input)).toEqual({ status: "content_changed" });
  expect(actor).not.toHaveBeenCalled();
});

it("marks truncated text and inventories", async () => {
  const long = record();
  long.deck.slides = Array.from({ length: 129 }, () => ({ narration: "x".repeat(6001) }));
  access.mockResolvedValue(long);
  const result = await resolveTutorTurn({ ...input, contentVersion: deckContent(long.deck.slides).contentVersion });
  if (result?.status !== "ok") throw Error("expected context");
  const context = JSON.parse(result.stepContext);
  expect(context.slides).toHaveLength(128);
  expect(context.inventoryNotice).toBe("Перелік неповний");
  expect(context.narration).toContain("[фрагмент скорочено]");
});

it("talks in the chat of the Studio lesson that replaced this topic's lesson, and only in that case", async () => {
  const project = (mode: string, topicId: string) => ({ id: mode, title: "Урок", requestTitle: "Урок", mode, baseTopicId: topicId, baseHref: null, state: "published", publicationRevision: false, publication: { subjectId: "subject", lessons: [{ id: "lesson", topicId: `${mode}-topic`, title: "Урок" }] } });
  const topicOf = async () => { const result = await resolveTutorTurn(input); return result?.status === "ok" && result.thread.kind === "subject_topic" ? result.thread.topicId : null; };
  publications.mockResolvedValue({ data: [project("extension", "topic"), project("revision", "other")], error: null });
  expect(await topicOf()).toBe("topic");
  publications.mockResolvedValue({ data: [project("revision", "topic")], error: null });
  expect(await topicOf()).toBe("revision-topic");
  publications.mockResolvedValue({ data: null, error: { message: "down" } });
  await expect(resolveTutorTurn(input)).rejects.toThrow();
});
