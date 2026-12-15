import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
vi.mock("@/server/scenarios/service", () => ({ SCENARIO_SERIES: "scenario.series", setEpisodeVideo: vi.fn() }));
vi.mock("@/server/decks/visuals", () => ({ generatedIllustration: vi.fn(), loadDeckImage: vi.fn() }));
vi.mock("./thumbnail", () => ({ lessonThumbnail: vi.fn() }));
vi.mock("./covers", () => ({ COVER_VERSION: 1 }));
vi.mock("./settings", () => ({ getYouTubeSettings: vi.fn(async () => ({ series: {} })), updateYouTubeSettings: vi.fn() }));
vi.mock("./client", () => ({
  addToPlaylist: vi.fn(async () => "item"), createPlaylist: vi.fn(async () => "PLnew"), describePlaylist: vi.fn(), myPlaylists: vi.fn(),
  playlistItems: vi.fn(), updateVideoSnippet: vi.fn(), setThumbnail: vi.fn(), YouTubeError: class extends Error {},
}));
import { syncSeriesPlaylist } from "./series";
import * as client from "./client";
import * as settings from "./settings";
import type { SeriesRef } from "@/lib/youtube-series";

const series: SeriesRef = { id: "s1", title: "Сонячна система", kind: "explainer", audience: "kids", episodes: [1, 2, 3, 4, 5].map(n => ({ title: `Серія ${n}`, logline: "" })) };

describe("syncSeriesPlaylist (Alex 2026-12-15: the series as one playlist)", () => {
  it("makes the playlist once, remembers it and adds the episodes in order", async () => {
    vi.mocked(client.myPlaylists).mockResolvedValue([]);
    vi.mocked(client.playlistItems).mockResolvedValue([]);
    const id = await syncSeriesPlaylist("tok", "fam", series, new Map([[4, "v5"], [1, "v2"]]));
    expect(id).toBe("PLnew");
    expect(client.createPlaylist).toHaveBeenCalledWith("tok", "Сонячна система", "public");
    expect(client.describePlaylist).toHaveBeenCalled();
    expect(settings.updateYouTubeSettings).toHaveBeenCalledWith("fam", { series: { s1: "PLnew" } });
    expect(vi.mocked(client.addToPlaylist).mock.calls.map(c => [c[2], c[4]])).toEqual([["v2", 0], ["v5", 1]]);
  });

  it("finds the playlist by the series name and puts earlier episodes before later ones", async () => {
    vi.mocked(client.addToPlaylist).mockClear();
    vi.mocked(client.createPlaylist).mockClear();
    vi.mocked(client.myPlaylists).mockResolvedValue([{ id: "PL1", title: "сонячна система " }]);
    vi.mocked(client.playlistItems).mockResolvedValue([{ itemId: "a", videoId: "v2" }, { itemId: "b", videoId: "v5" }]);
    await syncSeriesPlaylist("tok", "fam", series, new Map([[0, "v1"], [1, "v2"], [2, "v3"], [3, "v4"], [4, "v5"]]));
    expect(client.createPlaylist).not.toHaveBeenCalled();
    // 1 goes first, 3 and 4 between 2 and 5: the list ends up 1, 2, 3, 4, 5.
    expect(vi.mocked(client.addToPlaylist).mock.calls.map(c => [c[1], c[2], c[4]])).toEqual([["PL1", "v1", 0], ["PL1", "v3", 2], ["PL1", "v4", 3]]);
  });
});
