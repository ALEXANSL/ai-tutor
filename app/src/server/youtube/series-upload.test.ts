import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/server/scenarios/service", () => ({ claimEpisodeUpload: vi.fn(), listSeries: vi.fn(), setEpisodeYouTube: vi.fn() }));
vi.mock("./client", () => ({ uploadVideo: vi.fn(), YouTubeError: class extends Error {}, youtubeAccessToken: vi.fn() }));
vi.mock("./settings", () => ({ getYouTubeSettings: vi.fn(), openToken: vi.fn() }));
vi.mock("./series", () => ({ syncSeriesPlaylist: vi.fn(async () => "PL") }));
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

describe("one episode at a time (2026-12-15: four approved at once crashed together)", () => {
  it("uploads approved episodes one after another and picks up ones approved meanwhile", async () => {
    const svc = await import("@/server/scenarios/service");
    const client = await import("./client");
    const settings = await import("./settings");
    const { uploadSeriesVideos, seriesUploadRunning } = await import("./series-upload");
    const url = (n: number) => `https://cdn.pictory.ai/${n}.mp4`;
    const episodes: Record<string, unknown>[] = [1, 2, 3].map(n => ep({ videoUrl: url(n), youtube: n < 3 ? { source: url(n), approved: true, at: "2026-12-15T00:00:00Z" } : undefined }));
    const series = { request: { title: "Сонячна система", kind: "realistic", audience: "kids", minutes: 5 }, episodes } as unknown as ScenarioSeries;
    vi.mocked(svc.listSeries).mockImplementation(async () => [{ id: "s1", series }] as never);
    vi.mocked(svc.claimEpisodeUpload).mockResolvedValue(true);
    vi.mocked(settings.getYouTubeSettings).mockResolvedValue({ privacy: "public" } as never);
    let inFlight = 0, most = 0;
    vi.mocked(client.uploadVideo).mockImplementation(async () => {
      inFlight++; most = Math.max(most, inFlight);
      // While the first one is going up, the parent approves episode 3.
      episodes[2]!.youtube = { source: url(3), approved: true, at: "2026-12-15T00:00:00Z" } as never;
      await new Promise(r => setTimeout(r, 5));
      inFlight--;
      return { videoId: "AAAAAAAAAAA", privacy: "public" };
    });
    vi.mocked(svc.setEpisodeYouTube).mockImplementation(async (_f, _id, index, youtube) => { episodes[index]!.youtube = youtube as never; return undefined as never; });
    const mp4 = fakeMp4(300);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(mp4, { headers: { "content-type": "video/mp4" } }));
    const result = await uploadSeriesVideos("fam", { access: "tok", budgetMs: 10_000 });
    fetchSpy.mockRestore();
    expect(most).toBe(1);
    expect(vi.mocked(client.uploadVideo)).toHaveBeenCalledTimes(3);
    expect(result.uploaded).toBe(3);
    const { syncSeriesPlaylist } = await import("./series");
    // After each upload the series playlist is brought up to date with every episode already on YouTube.
    expect(vi.mocked(syncSeriesPlaylist)).toHaveBeenCalledTimes(3);
    expect([...vi.mocked(syncSeriesPlaylist).mock.calls[2]![3].keys()].sort()).toEqual([0, 1, 2]);
    expect(await seriesUploadRunning("fam")).toBe(false);
  });

  it("a mark older than 6 minutes is a dead run, not a running one", async () => {
    const svc = await import("@/server/scenarios/service");
    const { seriesUploadRunning, seriesUploadView } = await import("./series-upload");
    const url = "https://cdn.pictory.ai/x.mp4";
    const old = new Date(Date.now() - 7 * 60_000).toISOString();
    const fresh = new Date(Date.now() - 60_000).toISOString();
    const series = (busyAt: string) => ({ request: { title: "x" }, episodes: [ep({ videoUrl: url, youtube: { source: url, approved: true, busyAt, at: busyAt } })] }) as unknown as ScenarioSeries;
    vi.mocked(svc.listSeries).mockResolvedValueOnce([{ id: "s", series: series(old) }] as never);
    expect(await seriesUploadRunning("fam")).toBe(false);
    vi.mocked(svc.listSeries).mockResolvedValueOnce([{ id: "s", series: series(fresh) }] as never);
    expect(await seriesUploadRunning("fam")).toBe(true);
    expect(seriesUploadView(series(old)).upload(series(old).episodes[0]!)).toBe("waiting");
  });
});

/** ftyp + moov/mvhd (5-minute duration) + mdat padding, big enough to look like a video. */
function fakeMp4(seconds: number) {
  const bytes = new Uint8Array(60_000);
  const view = new DataView(bytes.buffer);
  const box = (at: number, size: number, name: string) => { view.setUint32(at, size); [...name].forEach((c, i) => { bytes[at + 4 + i] = c.charCodeAt(0); }); };
  box(0, 16, "ftyp");
  box(16, 116, "moov");
  box(24, 108, "mvhd");
  view.setUint32(32 + 12, 1000); // timescale
  view.setUint32(32 + 16, seconds * 1000); // duration
  box(132, 60_000 - 132, "mdat");
  return bytes;
}
