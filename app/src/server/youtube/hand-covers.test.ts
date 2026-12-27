import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./client", () => ({ setThumbnail: vi.fn(), youtubeAccessToken: vi.fn(async () => "access") }));
vi.mock("./settings", () => ({ getYouTubeSettings: vi.fn(), updateYouTubeSettings: vi.fn(), openToken: () => "refresh", currentGrade: vi.fn(async () => 6) }));
import { publicTextProblem } from "@/lib/youtube-public-text";
import { ADULT_CHANNEL_ID } from "@/lib/adult-channel";
import * as client from "./client";
import * as settings from "./settings";
import { HAND_COVERS, setHandCovers } from "./hand-covers";

const adult = HAND_COVERS.filter(c => c.channel === "adult");
const stored = (value: object) => vi.mocked(settings.getYouTubeSettings).mockResolvedValue({ token: "t", channelId: ADULT_CHANNEL_ID, ...value } as never);

describe("covers made by hand (D-261)", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "log").mockImplementation(() => {}); });

  it("has a few public-safe words and one cover per video", () => {
    expect(new Set(HAND_COVERS.map(c => c.videoId)).size).toBe(HAND_COVERS.length);
    for (const c of HAND_COVERS) {
      expect(publicTextProblem(c.words, "title")).toBeFalsy();
      expect(c.words.split(" ").length).toBeLessThanOrEqual(5);
    }
  });

  it("draws each cover under 2 MB, sets it once and remembers only those YouTube took", async () => {
    stored({});
    vi.mocked(client.setThumbnail).mockRejectedValueOnce(new Error("quota"));
    expect(await setHandCovers("f", "adult")).toBe(adult.length - 1);
    for (const call of vi.mocked(client.setThumbnail).mock.calls) expect(call[2].length).toBeLessThan(2 * 1024 * 1024);
    const done = vi.mocked(settings.updateYouTubeSettings).mock.calls[0]![1].handCovers!;
    expect(done).toEqual(adult.slice(1).map(c => `${c.videoId}@${c.rev}`));

    vi.mocked(client.setThumbnail).mockClear();
    stored({ handCovers: done });
    expect(await setHandCovers("f", "adult")).toBe(1);
    expect(vi.mocked(client.setThumbnail).mock.calls.map(c => c[1])).toEqual([adult[0]!.videoId]);
  }, 30_000);

  it("never touches a channel connected as the adult one by mistake", async () => {
    stored({ channelId: "other" });
    expect(await setHandCovers("f", "adult")).toBe(0);
    expect(client.setThumbnail).not.toHaveBeenCalled();
  });
});
