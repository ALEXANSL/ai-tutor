import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ result: { count: 0 as number | null, error: null as unknown }, filters: [] as unknown[][] }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gt", "neq"]) chain[m] = (...args: unknown[]) => { f.filters.push([m, ...args]); return chain; };
  chain.then = (resolve: (v: unknown) => unknown) => resolve(f.result);
  return { from: () => ({ select: () => chain }) };
} }));
vi.mock("./store", () => ({ WORK_TYPE: "presentation.prepare" }));
import { DECK_WORKERS, deckSlotsBusy, deckWaitSeconds } from "./slots";
beforeEach(() => { f.filters = []; });

it("counts other running deck steps and waits only when every slot is taken", async () => {
  f.result = { count: DECK_WORKERS - 1, error: null };
  expect(await deckSlotsBusy("me")).toBe(false);
  f.result = { count: DECK_WORKERS, error: null };
  expect(await deckSlotsBusy("me")).toBe(true);
  expect(f.filters).toContainEqual(["neq", "id", "me"]);
  expect(f.filters).toContainEqual(["eq", "status", "running"]);
});

it("never stops the work when the check itself fails", async () => {
  f.result = { count: null, error: { message: "timeout" } };
  expect(await deckSlotsBusy("me")).toBe(false);
});

it("spreads the waits between 20 and 40 seconds", () => {
  expect(deckWaitSeconds(0)).toBe(20);
  expect(deckWaitSeconds(0.999)).toBe(40);
});
