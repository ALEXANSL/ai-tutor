import { beforeEach, expect, it, vi } from "vitest";
import { queueLessonDeck, studioDeckKey } from "./lesson-deck";

const f = vi.hoisted(() => ({ insert: vi.fn(), get: vi.fn(), update: vi.fn(), enqueue: vi.fn() }));
vi.mock("@/server/audiobooks/store", () => ({ documentId: (key: string) => key }));
vi.mock("@/server/db/family-scope", () => ({
  forFamily: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name_uk: "Математика" } }) }) }),
    insert: f.insert,
  }),
}));
vi.mock("@/server/jobs/runner", () => ({ enqueueJob: f.enqueue }));
vi.mock("./kick", () => ({ kickDeck: vi.fn() }));
vi.mock("./store", () => ({ DECK_TYPE: "deck", WORK_TYPE: "work", getDeck: f.get, updateDeck: f.update }));

const input = { key: studioDeckKey("family", "project", 0), title: "Дроби", subjectId: "math", topicId: "topic", href: "/math-course-v2/x", wishes: "" };
beforeEach(() => {
  vi.clearAllMocks();
  f.insert.mockResolvedValue({ error: null });
});
it("retains the automatic theory format on a scheduled maths lesson", async () => {
  await queueLessonDeck("family", input);
  expect(f.insert.mock.calls[0]![1].payload.generated.math).toEqual({ format: "theory" });
});
it.each(["theory", "summary", "problems"] as const)("retains manual %s and reuses an existing completed deck", async format => {
  const math = format === "problems" ? { format, problems: ["42", "43"] } : { format };
  const request = { ...input, key: ["manual", format], math, source: "Зразок" };
  const id = await queueLessonDeck("family", request);
  const deck = f.insert.mock.calls[0]![1].payload;
  expect(deck.generated).toMatchObject({ math, source: request.source });
  f.insert.mockResolvedValue({ error: { code: "23505" } });
  f.get.mockResolvedValue({ ...deck, state: "ready", published: true });
  expect(await queueLessonDeck("family", request)).toBe(id);
  expect(f.get).toHaveBeenCalledWith("family", id);
  expect(f.update).not.toHaveBeenCalled();
  expect(f.enqueue).toHaveBeenCalledOnce();
});
