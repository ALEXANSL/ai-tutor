import { expect, it, vi } from "vitest";
import { libraryDecks } from "./library-decks";
const f = vi.hoisted(() => ({ select: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => f }));
vi.mock("@/server/decks/store", () => ({ DECK_TYPE: "presentation.deck" }));
vi.mock("@/server/subjects/queries", () => ({ getActiveImportedLessonsForTopics: async () => new Map([["topic", {}]]) }));
it("only lists published child decks with matching visible subjects and live lessons", async () => {
  const deck = { id: "ok", updated_at: "1", subjectId: "s", title: "Світ_тварин", topicId: "topic" };
  const data: Record<string, unknown[]> = {
    jobs: [deck, { ...deck, id: "solo", topicId: null }, { ...deck, id: "adult", audience: "adult" }, { ...deck, id: "news", news: "{}" },
      { ...deck, id: "hidden", subjectId: "hidden" }, { ...deck, id: "missing", topicId: "missing" }, { ...deck, id: "other", subjectId: "other" }],
    subjects: [{ id: "s", name_uk: "Природа" }, { id: "hidden", kind: "course", group_id: "g" }, { id: "other" }],
    topics: [{ id: "topic", subject_id: "s" }], course_groups: [],
  };
  const eq = vi.fn();
  f.select.mockImplementation((table: string) => {
    const chain = { eq: (...args: unknown[]) => { eq(...args); return chain; }, order: () => chain, in: () => chain, returns: async () => ({ data: data[table] }) };
    return chain;
  });
  expect((await libraryDecks("family")).map(d => d.id)).toEqual(["ok", "solo"]);
  const lookups = () => f.select.mock.calls.filter(([, cols]) => cols.includes("payload")).length;
  await libraryDecks("family");
  expect(lookups()).toBe(1);
  deck.updated_at = "2";
  await libraryDecks("family");
  expect(lookups()).toBe(2);
  await libraryDecks("another-family");
  expect(lookups()).toBe(3);
  expect(eq).toHaveBeenCalledWith("deck_card->>published", "true");
  expect(eq).toHaveBeenCalledWith("deck_card->>digest", "false");
});
