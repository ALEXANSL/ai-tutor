import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ deck: undefined as unknown, project: undefined as unknown, backup: undefined as unknown, deleted: [] as string[], resume: vi.fn(), schedule: vi.fn(), update: vi.fn() }));
const builder = (type: string) => { const chain: Record<string, unknown> = {}; for (const name of ["eq", "neq"]) chain[name] = (column: string, value: string) => { if (column === "type") m.deleted.push(value); return Object.assign(Promise.resolve({ error: null }), chain); }; void type; return chain; };
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => ({ delete: builder }) }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ storage: { from: () => ({ remove: async () => ({}) }) } }) }));
vi.mock("@/server/decks/store", () => ({ DECK_TYPE: "presentation.deck", WORK_TYPE: "presentation.prepare", getDeck: async () => m.deck, updateDeck: m.update, pptxPath: () => "a", pdfPath: () => "b" }));
vi.mock("@/server/decks/pptx-storage", () => ({ PPTX_BUCKET: "x" }));
vi.mock("@/server/decks/backup", () => ({ loadDeckBackup: async () => m.backup, removeDeckBackup: vi.fn(), stoppedDeckPatch: () => ({ state: "ready" }) }));
vi.mock("@/server/decks/lesson-deck", () => ({ scheduleDeck: m.schedule }));
vi.mock("./store", () => ({ readStudioProject: async () => m.project, STUDIO_PROJECT: "studio.project", STUDIO_STEP: "studio.step" }));
vi.mock("./workflow", () => ({ resumeStudio: m.resume }));
vi.mock("./wake", () => ({ kickStudio: vi.fn() }));
import { discardAttentionItem, restartAttentionItem } from "./attention";

beforeEach(() => { m.deleted = []; m.backup = undefined; vi.clearAllMocks(); });

it("deletes a stopped draft lesson with its steps and saved parts", async () => {
  m.project = { state: "failed", revision: 3 };
  expect((await discardAttentionItem("f", "lesson", "id")).status).toBe("ok");
  expect(m.deleted).toEqual(["studio.step", "studio.unit", "studio.project"]);
});

it("never deletes a lesson the child already sees or one still being prepared", async () => {
  m.project = { state: "needs_changes", revision: 3, publication: { packageId: "p" } };
  expect((await discardAttentionItem("f", "lesson", "id")).status).toBe("error");
  m.project = { state: "generating", revision: 3 };
  expect((await discardAttentionItem("f", "lesson", "id")).status).toBe("error");
  m.deck = { state: "error", published: true };
  expect((await discardAttentionItem("f", "presentation", "id")).status).toBe("error");
  expect(m.deleted).toEqual([]);
});

it("brings back the ready version when a remake of a presentation failed", async () => {
  m.deck = { state: "error", published: true }; m.backup = { state: "ready", slides: [] };
  expect(await discardAttentionItem("f", "presentation", "id")).toMatchObject({ status: "ok" });
  expect(m.update).toHaveBeenCalled(); expect(m.deleted).toEqual([]);
});

it("restarts with the command that fits the stop", async () => {
  m.project = { state: "needs_changes", revision: 4 };
  await restartAttentionItem("f", "lesson", "id");
  expect(m.resume).toHaveBeenLastCalledWith("f", "id", 4, "revise");
  m.project = { state: "failed", revision: 5, pendingModelCall: { billed: false } };
  await restartAttentionItem("f", "lesson", "id");
  expect(m.resume).toHaveBeenLastCalledWith("f", "id", 5, "restart");
  m.project = { state: "paused", revision: 6 };
  await restartAttentionItem("f", "lesson", "id");
  expect(m.resume).toHaveBeenLastCalledWith("f", "id", 6, "retry");
  m.deck = { state: "error", revision: 1 };
  await restartAttentionItem("f", "presentation", "id");
  expect(m.update).toHaveBeenCalledWith("f", "id", m.deck, { state: "processing", error: "", retry: null }); expect(m.schedule).toHaveBeenCalled();
});
