import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NarratedDeck } from "@/lib/narrated-deck";
const f = vi.hoisted(() => ({ options: vi.fn(), link: vi.fn(), entries: vi.fn(), titles: vi.fn(), actor: vi.fn(), resume: vi.fn(), round: vi.fn(), slots: vi.fn(), subject: vi.fn(), deckChat: vi.fn() }));
vi.mock("@/server/decks/placement", () => ({ deckLessonOptions: f.options }));
vi.mock("./target", () => ({ lessonLinkFromHref: f.link }));
vi.mock("@/server/eschool/store", () => ({ listSchoolEntries: f.entries }));
vi.mock("@/server/homework/store", () => ({ listHomeworkTitles: f.titles }));
vi.mock("@/server/voice/service", () => ({ voiceActor: f.actor }));
vi.mock("@/server/lessons/deckChat", () => ({ deckChatAvailable: f.deckChat }));
vi.mock("./playback", () => ({ readResumePoint: f.resume }));
vi.mock("./practice", () => ({ buildRound: f.round, missionSlots: f.slots }));
vi.mock("@/server/subjects/queries", () => ({ getSubjectDetail: f.subject }));
import { getHub } from "./hub";
const deck = { subjectId: "subject", topicId: "topic", title: "Дроби", revision: 3, slides: [{ narration: "Текст", notes: "PRIVATE" }], generated: { plan: { slides: [{ heading: " Вступ ", key: "PRIVATE" }] } } } as unknown as NarratedDeck;
const open = (value = deck) => getHub({ familyId: "family", appUserId: "user", id: "deck", deck: value });
beforeEach(() => {
  vi.resetAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {});
  f.options.mockResolvedValue([{ id: "topic", title: "Дроби", href: "/math-course-v2/x" }]);
  f.link.mockResolvedValue({ subjectId: "subject", topicId: "topic", lessonKey: "math:x", target: { kind: "course", refTable: "course_v2_screens", refId: "s" }, questions: [{ id: "q", displayMd: "PRIVATE question" }] });
  f.entries.mockResolvedValue({ entries: [] }); f.titles.mockResolvedValue([{ id: "w", title: "Моя робота", state: "ready" }]);
  f.actor.mockResolvedValue({ child: { id: "child" } }); f.resume.mockResolvedValue(null); f.subject.mockResolvedValue({ name: "Математика" });
  f.round.mockResolvedValue({ quizRevision: "quiz", slots: [{ slotId: "slot" }] }); f.slots.mockResolvedValue([{ slotId: "slot", status: "new" }]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("gives every part its state and sends neither questions, notes nor plan keys (Q25)", async () => {
  const hub = await open();
  expect(hub).toMatchObject({ version: 3, subject: { name: "Математика" }, mission: [{ slotId: "slot" }], slides: [{ narration: "Текст", heading: "Вступ" }] });
  expect(hub.data.homework!.works).toEqual([{ id: "w", title: "Моя робота", state: "ready", href: expect.stringContaining("&deck=deck&work=w") }]);
  expect(f.titles).toHaveBeenCalledWith("family", "child", "math:x"); expect(JSON.stringify(hub)).not.toContain("PRIVATE");
});
it("keeps the lesson and the other parts when one part fails (Q12)", async () => {
  f.entries.mockRejectedValue(new Error("diary")); f.titles.mockRejectedValue(new Error("works")); f.round.mockRejectedValue(new Error("keys")); f.subject.mockRejectedValue(new Error("subject"));
  const hub = await open();
  expect(hub.mission).toEqual([]); expect(hub.data.dialogue).not.toBeNull(); expect(hub.data.homework).toMatchObject({ items: [], works: [] }); expect(hub.data.failed).toBeUndefined();
  f.options.mockRejectedValue(new Error("down")); expect((await open()).data).toEqual({ lesson: null, dialogue: null, homework: null, failed: true });
});
it("offers the talk about the slides, and nothing else, in a lesson without a topic", async () => {
  f.deckChat.mockResolvedValue(true);
  const topicless = { ...deck, topicId: null, published: true, state: "ready" } as NarratedDeck;
  expect((await open(topicless)).data).toEqual({ lesson: null, dialogue: { about: "deck" }, homework: null });
  expect(f.deckChat).toHaveBeenCalledWith("family", "child", "deck");
  f.deckChat.mockResolvedValue(false); expect((await open(topicless)).data.dialogue).toBeNull();
});
it("opens the presentation alone without a topic and when the hub is switched off (Q34)", async () => {
  expect((await open({ ...deck, topicId: null })).data).toEqual({ lesson: null, dialogue: null, homework: null });
  vi.stubEnv("CHILD_HUB", "off"); vi.clearAllMocks(); const hub = await open();
  expect(hub.data).toEqual({ lesson: null, dialogue: null, homework: null }); expect(f.options).not.toHaveBeenCalled(); expect(hub.slides).toHaveLength(1);
});
