import { expect, it, vi } from "vitest";
import { libraryDecks } from "./library-decks";
const f = vi.hoisted(() => ({ select: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => f }));
vi.mock("@/server/decks/store", () => ({ DECK_TYPE: "presentation.deck" }));
vi.mock("@/server/subjects/queries", () => ({ getActiveImportedLessonsForTopics: async () => new Map([["topic", {}]]) }));
it("only lists published child decks with matching visible subjects and live lessons", async () => {
  const deck = { id: "ok", subjectId: "s", title: "Світ_тварин", topicId: "topic" };
  const data: Record<string, unknown[]> = {
    jobs: [deck, { ...deck, id: "solo", topicId: null }, { ...deck, audience: "adult" }, { ...deck, news: "{}" },
      { ...deck, subjectId: "hidden" }, { ...deck, topicId: "missing" }, { ...deck, subjectId: "other" }],
    subjects: [{ id: "s", name_uk: "Природа" }, { id: "hidden", kind: "course", group_id: "g" }, { id: "other" }],
    topics: [{ id: "topic", subject_id: "s" }], course_groups: [],
  };
  const eq = vi.fn();
  f.select.mockImplementation((table: string) => {
    const chain = { eq: (...args: unknown[]) => { eq(...args); return chain; }, order: () => chain, in: () => chain, returns: async () => ({ data: data[table] }) };
    return chain;
  });
  expect((await libraryDecks("family")).map(d => d.id)).toEqual(["ok", "solo"]);
  expect(eq).toHaveBeenCalledWith("deck_card->>published", "true");
  expect(eq).toHaveBeenCalledWith("deck_card->>digest", "false");
});
