import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
vi.mock("@/server/decks/store", () => ({ DECK_TYPE: "deck", getDeck: vi.fn(), updateDeck: vi.fn() }));
vi.mock("@/server/decks/sweep", () => ({ recoverDeckQueue: vi.fn() }));
vi.mock("./attention", () => ({ restartAttentionItem: vi.fn() }));
vi.mock("./store", () => ({ STUDIO_PROJECT: "studio.project", STUDIO_STEP: "studio.step", readStudioProject: vi.fn(), saveStudioProject: vi.fn() }));
vi.mock("./wake", () => ({ requestStudioContinuation: vi.fn() }));
import { deckDecision, lessonDecision } from "./supervisor";

const now = Date.parse("2026-12-17T14:00:00Z");
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const lesson = (extra: Partial<Parameters<typeof lessonDecision>[0]> = {}) => ({ state: "failed", phase: "outline", cursor: 0, updatedAt: ago(2), code: "STUDIO-SOURCE-NO-PROGRESS", ...extra });

it("restarts a stopped step with growing pauses, at most four times", () => {
  expect(lessonDecision(lesson(), now)).toEqual({ act: "restart", key: "outline:0", count: 1, reset: false });
  expect(lessonDecision(lesson({ updatedAt: ago(0) }), now)).toEqual({ act: "wait" });
  expect(lessonDecision(lesson({ updatedAt: ago(3), recovery: { key: "outline:0", count: 1, at: ago(3) } }), now)).toEqual({ act: "wait" });
  expect(lessonDecision(lesson({ updatedAt: ago(6), recovery: { key: "outline:0", count: 1, at: ago(6) } }), now)).toMatchObject({ act: "restart", count: 2 });
  expect(lessonDecision(lesson({ updatedAt: ago(600), recovery: { key: "outline:0", count: 4, at: ago(600) } }), now)).toEqual({ act: "skip" });
  // A new step starts its own count.
  expect(lessonDecision(lesson({ phase: "plan", recovery: { key: "outline:0", count: 4, at: ago(2) } }), now)).toMatchObject({ act: "restart", count: 1 });
});
it("retries «no money» every hour without a limit and resets the tried AIs", () => {
  expect(lessonDecision(lesson({ code: "STUDIO-AI-FUNDS", updatedAt: ago(30) }), now)).toEqual({ act: "wait" });
  expect(lessonDecision(lesson({ code: "STUDIO-AI-FUNDS", updatedAt: ago(61), recovery: { key: "outline:0", count: 9, at: ago(61) } }), now)).toMatchObject({ act: "restart", reset: true });
  expect(lessonDecision(lesson({ code: "STUDIO-BUDGET", updatedAt: ago(90) }), now)).toMatchObject({ act: "restart" });
});
it("leaves decisions that need the parent alone", () => {
  for (const code of ["STUDIO-CAP", "STUDIO-CONTEXT", "STUDIO-AI-REQUEST-SCHEMA"]) expect(lessonDecision(lesson({ code, updatedAt: ago(500) }), now)).toEqual({ act: "skip" });
  for (const state of ["paused", "needs_changes", "ready"]) expect(lessonDecision(lesson({ state }), now)).toEqual({ act: "skip" });
});
it("restarts stopped presentations three times, and money stops hourly", () => {
  expect(deckDecision({ error: "Помилка шаблону", updatedAt: ago(6) }, now)).toMatchObject({ act: "restart", count: 1 });
  expect(deckDecision({ error: "Помилка шаблону", updatedAt: ago(6), recovery: { count: 3, at: ago(500) } }, now)).toEqual({ act: "skip" });
  // D-217: a presentation the parent stopped waits for their «Продовжити».
  expect(deckDecision({ error: "x", updatedAt: ago(600), parentStopped: true }, now)).toEqual({ act: "skip" });
  expect(deckDecision({ error: "Підготовку зупинено. Можна продовжити", updatedAt: ago(600) }, now)).toEqual({ act: "skip" });
  expect(deckDecision({ error: "Закінчились кошти в OpenAI, поповни баланс", updatedAt: ago(20) }, now)).toEqual({ act: "wait" });
  expect(deckDecision({ error: "Закінчились кошти в OpenAI, поповни баланс", updatedAt: ago(70), recovery: { count: 7, at: ago(70) } }, now)).toMatchObject({ act: "restart" });
});
