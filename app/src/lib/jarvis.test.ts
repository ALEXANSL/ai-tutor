import { it, expect } from "vitest";
import { allowance, priorities, roomBack } from "./jarvis";
import type { CatalogItem } from "./brainstorm";

it("separates missing data, alert thresholds and overspend", () => {
  for (const n of [NaN, Infinity, -1]) expect(allowance(n, 100)).toBeNull();
  expect(allowance(0, 0)).toEqual({ remaining: 0, percent: 100, status: "Ліміт вичерпано" });
  expect(allowance(5, 0)?.percent).toBe(100);
  expect(allowance(0, -1)).toBeNull();
  expect(allowance(74, 100)?.status).toBe("У межах бюджету");
  expect(allowance(75, 100)?.status).toContain("25%");
  expect(allowance(90, 100)?.status).toContain("10%");
  expect(allowance(120, 100)).toEqual({ remaining: 0, percent: 100, status: "Ліміт вичерпано" });
});
it("returns to the same room with safely encoded Ukrainian search or to a known default", () => {
  const url = new URL(roomBack("abc", { origin:"catalog", q:"мій #тест &?", view:"archive", topic:"money" }), "https://test.invalid");
  expect(url.searchParams.get("q")).toBe("мій #тест &?");
  expect(url.searchParams.get("view")).toBe("archive");
  expect(url.searchParams.get("topic")).toBe("money");
  expect(url.hash).toBe("#room-abc");
  expect(roomBack("abc", {origin:"jarvis"})).toBe("/parent#room-abc");
  expect(roomBack("abc", {origin:"//external"})).toBe("/parent/brainstorm");
});
it("prioritises paused rooms without leaking archived work or mutating the catalog", () => {
  const row = (id: string, state: string, updatedAt: string): CatalogItem => ({id, state, updatedAt, createdAt: updatedAt, question:id, round:0, costUsd:0});
  const rows = [row("a","running","2026-03-01"), row("b","paused","2026-01-01"), row("c","paused","2026-02-01"), {...row("d","paused","2026-03-01"), archived:true}];
  const result = priorities(rows);
  expect(result.waiting).toBe(2);
  expect(result.recent.map(x=>x.id)).toEqual(["c","b","a"]);
  expect(rows[0]?.id).toBe("a");
});

it("reserves up to two slots for ongoing rooms and fills unused slots", () => {
  const rooms = (state: string, count: number) => Array.from({ length: count }, (_, i) => ({
    id: state + i, state, question: state, round: 1, updatedAt: new Date(1000 * i).toISOString(),
  }));
  const paused = rooms("paused", 8);
  const running = rooms("running", 7);
  const ids = (p: number, r: number) =>
    priorities([...paused.slice(0, p), ...running.slice(0, r)]).recent.map(s => s.id);
  expect(ids(8, 7)).toEqual(["paused7", "paused6", "paused5", "paused4", "running6", "running5"]);
  expect(ids(8, 1)).toEqual(["paused7", "paused6", "paused5", "paused4", "paused3", "running0"]);
  expect(ids(8, 0)).toHaveLength(6);
  expect(ids(0, 7)).toHaveLength(6);
  expect(ids(0, 0)).toEqual([]);
});
