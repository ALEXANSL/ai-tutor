import { beforeEach, expect, it, vi } from "vitest";

const range = vi.hoisted(() => vi.fn());
const filters = vi.hoisted(() => vi.fn());
vi.mock("../db/family-scope", () => ({ forFamily: (family: string) => ({ select: () => {
  const query = { eq: (...a: unknown[]) => { filters(family, ...a); return query; }, gte: (...a: unknown[]) => { filters(...a); return query; }, order: () => query,
    range: (from: number) => ({ returns: () => range(from) }) };
  return query;
} }) }));
import { voiceLimitReached } from "./voice-limit";

const now = new Date("2026-12-28T10:00:00Z");
const rows = (n: number, cost: number | string) => ({ data: Array.from({ length: n }, () => ({ cost_usd: cost })), error: null });
beforeEach(() => { range.mockReset(); filters.mockReset(); });

it("stops at $5 a month and counts only this family's voice talk", async () => {
  range.mockResolvedValueOnce(rows(3, "1.6"));
  expect(await voiceLimitReached("demo", now)).toBe(false);
  expect(filters.mock.calls).toEqual([["demo", "role", "mia_voice"], ["created_at", "2026-12-01T00:00:00.000Z"]]);
  range.mockResolvedValueOnce(rows(3, "1.7"));
  expect(await voiceLimitReached("demo", now)).toBe(true);
});
it("reads past the first thousand calls and closes when the spend is unreadable", async () => {
  range.mockResolvedValueOnce(rows(1000, 0.004)).mockResolvedValueOnce(rows(300, 0.004));
  expect(await voiceLimitReached("demo", now)).toBe(true);
  expect(range.mock.calls).toEqual([[0], [1000]]);
  range.mockResolvedValueOnce({ data: null, error: new Error("down") });
  expect(await voiceLimitReached("demo", now)).toBe(true);
});
