import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/server/scenarios/service", () => ({ claimEpisodeUpload: vi.fn(), listSeries: vi.fn(), setEpisodeYouTube: vi.fn() }));
vi.mock("./client", () => ({ uploadVideo: vi.fn(), YouTubeError: class extends Error {}, youtubeAccessToken: vi.fn() }));
vi.mock("./settings", () => ({ getYouTubeSettings: vi.fn(), openToken: vi.fn() }));
import { fetchVideo, seriesUploadView } from "./series-upload";
import type { ScenarioSeries } from "@/lib/scenario-studio";

const ep = (extra: object) => ({ title: "t", logline: "l", ...extra });
describe("Pictory → YouTube only by the parent's button (review of PR #292)", () => {
  it("a pasted link is only «ready»; approved ones queue; YouTube links are done", () => {
    const url = "https://cdn.pictory.ai/ep.mp4";
    const series = { episodes: [
      ep({ videoUrl: url }),
      ep({ videoUrl: url, youtube: { source: url, approved: true, at: "2026-12-09T00:00:00Z" } }),
      ep({ videoUrl: "https://youtu.be/AAAAAAAAAAA" }),
      ep({ videoUrl: "https://cdn.pictory.ai/new.mp4", youtube: { source: url, approved: true, at: "2026-12-09T00:00:00Z" } }),
    ] } as unknown as ScenarioSeries;
    const { upload } = seriesUploadView(series);
    expect(series.episodes.map(upload)).toEqual(["ready", "waiting", "done", "ready"]);
  });
});

describe("fetchVideo", () => {
  it("never takes a video out of a share page", async () => {
    const page = "<html><meta property=\"og:video\" content=\"https://cdn.pictory.ai/other.mp4\"></html>";
    const calls: string[] = [];
    const fake = (async (u: string) => { calls.push(String(u)); return new Response(page, { headers: { "content-type": "text/html" } }); }) as unknown as typeof fetch;
    await expect(fetchVideo("https://video.pictory.ai/a/b?el=app_video_share", fake)).rejects.toThrow(/сторінку перегляду/);
    expect(calls).toHaveLength(1);
  });
});

describe("seriesUploadView with an uploaded file", () => {
  it("is ready to upload when only a file is there", () => {
    const series = { episodes: [{ title: "a", logline: "b", file: { path: "scenario-episodes/f/s/1-x.mp4", at: "2026-12-09T00:00:00Z" } }] } as unknown as ScenarioSeries;
    expect(seriesUploadView(series).upload(series.episodes[0]!)).toBe("ready");
  });
});
