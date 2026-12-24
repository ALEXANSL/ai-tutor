import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ row: vi.fn(), upsert: vi.fn(), decks: vi.fn(), deck: vi.fn(), progress: vi.fn(), questions: vi.fn(), round: vi.fn(), slots: vi.fn(), enabled: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => { const query = { eq: () => query, maybeSingle: f.row }; return { select: () => query, upsert: f.upsert }; } }));
vi.mock("@/server/decks/store", () => ({ listDecks: f.decks, getDeck: f.deck }));
vi.mock("./hub", () => ({ hubEnabled: f.enabled }));
vi.mock("./load", () => ({ deckQuestions: f.questions }));
vi.mock("./practice", () => ({ buildRound: f.round, missionSlots: f.slots }));
vi.mock("./store", () => ({ readProgress: f.progress }));
import { homeworkGate, saveLearningRules } from "./rules";

const lesson = { subjectId: "math", topicId: "topic" };
const gate = () => homeworkGate("family", "viewer", lesson);
const heard = (ms: number) => ({ state: { segments: [{ id: "a", durationMs: 1000 }], playback: { covered: { a: [[0, ms]] } } } });
const rules = (all: object) => f.row.mockResolvedValue({ data: { payload: { all } }, error: null });
beforeEach(() => {
  vi.resetAllMocks();
  f.enabled.mockReturnValue(true); f.upsert.mockResolvedValue({ error: null });
  f.decks.mockResolvedValue([{ id: "one" }]); f.deck.mockResolvedValue({ published: true, state: "ready", slides: [{ narration: "а" }] });
  f.progress.mockResolvedValue({ current: heard(890), earlier: null });
  f.questions.mockResolvedValue([]); f.round.mockResolvedValue({}); f.slots.mockResolvedValue([{ status: "mastered" }, { status: "review" }, { status: "open" }, { status: "skipped" }, { status: "new" }]);
});

it("asks for nothing and reads no lesson while no rule is on", async () => {
  f.row.mockResolvedValue({ data: null, error: null });
  expect(await gate()).toEqual({}); expect(f.decks).not.toHaveBeenCalled();
});
it("counts what is really heard and answered", async () => {
  rules({ lesson: true, mission: true, attempt: true });
  expect(await gate()).toEqual({ lesson: { deckId: "one", percent: 89 }, mission: { deckId: "one", left: 2 }, attempt: true });
  f.progress.mockResolvedValue({ current: heard(100), earlier: heard(900) }); f.slots.mockResolvedValue([{ status: "open" }]);
  expect(await gate()).toEqual({ attempt: true });
  f.progress.mockResolvedValue({ current: null, earlier: null });
  expect((await gate()).lesson).toEqual({ deckId: "one", percent: 0 });
});
it("is content with any one finished presentation of the topic", async () => {
  rules({ lesson: true }); f.decks.mockResolvedValue([{ id: "one" }, { id: "two" }]);
  f.progress.mockImplementation(async ({ deckId }) => ({ current: heard(deckId === "two" ? 950 : 100), earlier: null }));
  expect(await gate()).toEqual({});
});
it("never blocks the child when a step is impossible or cannot be read", async () => {
  rules({ lesson: true, mission: true }); const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  f.decks.mockResolvedValue([]); expect(await gate()).toEqual({});
  f.decks.mockResolvedValue([{ id: "one" }]); f.deck.mockResolvedValue({ published: false }); expect(await gate()).toEqual({});
  f.deck.mockRejectedValue(new Error("db")); expect(await gate()).toEqual({});
  f.row.mockResolvedValue({ data: null, error: { code: "x" } }); expect(await gate()).toEqual({});
  f.row.mockClear(); f.enabled.mockReturnValue(false); expect(await gate()).toEqual({}); expect(f.row).not.toHaveBeenCalled();
  quiet.mockRestore();
});
it("reports a failed save", async () => {
  f.upsert.mockResolvedValue({ error: { code: "x" } });
  await expect(saveLearningRules("family", { all: {}, subjects: {}, offOn: null })).rejects.toThrow("Не вдалося зберегти");
});
