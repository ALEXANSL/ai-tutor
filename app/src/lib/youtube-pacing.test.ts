import { describe, expect, it } from "vitest";
import { DAILY_LESSON_UPLOADS, UPLOADS_KEPT, dailyUploads, uploadWaitMs, waitNote, withUpload } from "./youtube-pacing";

const now = Date.parse("2026-12-14T12:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();

describe("youtube pacing (D-192)", () => {
  it("uploads at once while fewer than the daily number went up in the last 24 hours", () => {
    expect(uploadWaitMs(undefined, now)).toBe(0);
    expect(uploadWaitMs([hoursAgo(1), hoursAgo(2), hoursAgo(3)], now)).toBe(0);
    expect(uploadWaitMs([hoursAgo(25), hoursAgo(26), hoursAgo(30), hoursAgo(40), hoursAgo(1)], now)).toBe(0);
  });

  it("waits until the oldest counted upload leaves the 24-hour window", () => {
    const recent = [hoursAgo(20), hoursAgo(5), hoursAgo(3), hoursAgo(1)];
    expect(uploadWaitMs(recent, now, 4)).toBe(4 * 3600_000 + 60_000);
    // More than the cap (an older run): the cap-th newest decides.
    expect(uploadWaitMs([hoursAgo(23), ...recent], now, 4)).toBe(4 * 3600_000 + 60_000);
    expect(uploadWaitMs(recent, now, 6)).toBe(0);
  });

  it("ignores broken and future times", () => {
    expect(uploadWaitMs(["nope", hoursAgo(4)], now, 1)).toBe(20 * 3600_000 + 60_000);
    expect(uploadWaitMs(["nope", "", new Date(now + 3600_000).toISOString(), hoursAgo(1), hoursAgo(2), hoursAgo(3)], now)).toBe(0);
  });

  it("uses the parent's daily number, 0 meaning no limit (Alex 2026-12-14)", () => {
    expect(DAILY_LESSON_UPLOADS).toBe(6);
    expect(dailyUploads(undefined)).toBe(6);
    expect(dailyUploads(10)).toBe(10);
    expect(dailyUploads(7)).toBe(6);
    expect(dailyUploads(0)).toBe(0);
    const many = Array.from({ length: 15 }, (_, i) => hoursAgo(i + 0.5));
    expect(uploadWaitMs(many, now, 0)).toBe(0);
  });

  it("remembers a bounded list of upload times", () => {
    let list: string[] = [];
    for (let i = 0; i < UPLOADS_KEPT + 5; i++) list = withUpload(list, now + i);
    expect(list).toHaveLength(UPLOADS_KEPT);
    expect(list.at(-1)).toBe(new Date(now + UPLOADS_KEPT + 4).toISOString());
  });

  it("tells the parent when the lesson will go up, in the family's time zone", () => {
    const note = waitNote(4 * 3600_000, "Europe/Kyiv", now, 4);
    expect(note).toContain("до 4 нових уроків на добу");
    expect(note).toMatch(/18:00/); // 16:00 UTC = 18:00 in Kyiv (winter)
  });
});
