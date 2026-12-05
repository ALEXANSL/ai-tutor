import { expect, it } from "vitest";
import { syncDue, syncRange } from "../../../companion/eschool/auto.mjs";

it("reads Monday of this week to Sunday of the next one in Kyiv time (14 days)", () => {
  expect(syncRange(new Date("2026-12-05T12:00:00Z"))).toEqual({ start: "2026-11-30", end: "2026-12-13" });
  // Sunday 23:30 UTC is already Monday in Kyiv.
  expect(syncRange(new Date("2026-12-06T23:30:00Z"))).toEqual({ start: "2026-12-07", end: "2026-12-20" });
});

it("syncs once a day and retries failed tries without hammering the diary", () => {
  const now = Date.parse("2026-12-05T12:00:00Z"), hour = 3600000;
  expect(syncDue(now, now - 2 * hour, 0, "alarm")).toBe(false);
  expect(syncDue(now, now - 21 * hour, 0, "alarm")).toBe(true);
  expect(syncDue(now, now - 21 * hour, now - 10 * 60000, "alarm")).toBe(false);
  expect(syncDue(now, now - 21 * hour, now - 10 * 60000, "diary")).toBe(true);
  expect(syncDue(now, 0, now - 5000, "paired")).toBe(true);
});
