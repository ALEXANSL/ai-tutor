import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ getServerSecret: vi.fn() }));
vi.mock("@/server/decks/visuals", () => ({ loadDeckImage: vi.fn() }));
vi.mock("./thumbnail", () => ({ lessonThumbnail: vi.fn(async () => new Uint8Array(1)) }));
vi.mock("./settings", () => ({ getYouTubeSettings: vi.fn(), updateYouTubeSettings: vi.fn() }));
import { applyCover, COVER_VERSION, coversBlocked, seriesCoverWanted } from "./covers";
import * as settings from "./settings";

const lesson = { title: "Т", subject: null, grade: null };
const answer = (status: number, reason: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: reason, errors: [{ reason }] } }), { status })));
const stored = (covers: object) => vi.mocked(settings.getYouTubeSettings).mockResolvedValue({ covers } as never);

describe("covers after a refusal (2026-12-23: one refusal stopped them for good)", () => {
  beforeEach(() => { vi.mocked(settings.updateYouTubeSettings).mockClear(); stored({ version: COVER_VERSION, done: ["a"] }); vi.spyOn(console, "error").mockImplementation(() => {}); });

  it("a spent quota (also HTTP 403) never blocks covers", async () => {
    answer(403, "quotaExceeded");
    expect(await applyCover("f", "t", "v", lesson)).toBe(false);
    expect(settings.updateYouTubeSettings).not.toHaveBeenCalled();
  });
  it("a real refusal blocks them for a day, not longer", async () => {
    answer(403, "forbidden");
    await applyCover("f", "t", "v", lesson);
    const saved = vi.mocked(settings.updateYouTubeSettings).mock.calls[0]![1];
    expect(saved.covers).toMatchObject({ done: ["a"] });
    expect(coversBlocked(saved)).toBeTruthy();
    expect(coversBlocked(saved, Date.now() + 86_400_000)).toBeNull();
  });
  it("an old block without a date is tried again and cleared by a success", async () => {
    stored({ version: COVER_VERSION, done: ["a"], blocked: "old" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    expect(await applyCover("f", "t", "v", lesson)).toBe(true);
    expect(settings.updateYouTubeSettings).toHaveBeenCalledWith("f", { covers: { version: COVER_VERSION, done: ["a", "v"] } });
  });
});

describe("series covers", () => {
  it("leaves older episodes' own covers alone and draws them for new ones", () => {
    expect(seriesCoverWanted("2026-12-22T18:56:00Z")).toBe(true);
    expect(seriesCoverWanted("2026-12-15T10:00:00Z")).toBe(false);
    expect(seriesCoverWanted(undefined)).toBe(false);
  });
});
