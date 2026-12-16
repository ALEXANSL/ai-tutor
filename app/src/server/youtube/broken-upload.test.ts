import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { brokenUpload, type ChannelVideo } from "./client";

const video = (uploadStatus: ChannelVideo["status"]["uploadStatus"], hoursAgo: number): ChannelVideo => ({
  id: "x", snippet: { title: "Земля і Місяць", publishedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString() },
  status: { privacyStatus: "public", uploadStatus },
});

describe("brokenUpload (2026-12-16: an episode «обробляється» on YouTube for a day)", () => {
  it("a video still processing after 6 hours, or failed/rejected, is broken", () => {
    expect(brokenUpload(video("uploaded", 24))).toBe(true);
    expect(brokenUpload(video("failed", 0))).toBe(true);
    expect(brokenUpload(video("rejected", 0))).toBe(true);
  });
  it("a fresh upload still processing, or a processed one, is fine", () => {
    expect(brokenUpload(video("uploaded", 1))).toBe(false);
    expect(brokenUpload(video("processed", 48))).toBe(false);
    expect(brokenUpload(video(undefined, 48))).toBe(false);
  });
});
