import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const family = "11111111-1111-4111-8111-111111111111", series = "22222222-2222-4222-8222-222222222222";
const path = `scenario-episodes/${family}/${series}/3-33333333-3333-4333-8333-333333333333.mp4`;
const mock = vi.hoisted(() => ({ auth: vi.fn(), read: vi.fn(), sign: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: mock.auth }));
vi.mock("@/server/scenarios/service", () => ({ readSeries: mock.read, setEpisodeFile: vi.fn() }));
vi.mock("@/server/decks/video", () => ({ VIDEO_BUCKET: "video_lessons" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ storage: { from: () => ({ createSignedUrl: mock.sign }) } }) }));
import { GET } from "./route";
const get = (query: string) => GET(new NextRequest(`http://localhost/api/parent/scenario-studio/episode-file?${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  mock.auth.mockResolvedValue({ familyId: family });
  mock.read.mockResolvedValue({ episodes: [{ file: { path } }, {}] });
  mock.sign.mockResolvedValue({ data: { signedUrl: "https://storage.test/signed" }, error: null });
});

describe("stored episode: watch and save before YouTube", () => {
  it("needs the parent", async () => {
    mock.auth.mockRejectedValue(new Error("not parent"));
    await expect(get(`seriesId=${series}&index=0`)).rejects.toThrow();
    expect(mock.sign).not.toHaveBeenCalled();
  });
  it("redirects to a private link, as a download only when asked", async () => {
    const watch = await get(`seriesId=${series}&index=0`);
    expect(watch.status).toBe(307);
    expect(watch.headers.get("location")).toBe("https://storage.test/signed");
    expect(mock.sign).toHaveBeenLastCalledWith(path, 3600, undefined);
    await get(`seriesId=${series}&index=0&download=1`);
    expect(mock.sign).toHaveBeenLastCalledWith(path, 3600, { download: "episode-1.mp4" });
  });
  it("refuses bad ids, episodes without a file and foreign paths", async () => {
    expect((await get("seriesId=x&index=0")).status).toBe(400);
    expect((await get(`seriesId=${series}`)).status).toBe(400);
    expect((await get(`seriesId=${series}&index=1`)).status).toBe(404);
    mock.read.mockResolvedValue({ episodes: [{ file: { path: "scenario-episodes/other/x.mp4" } }] });
    expect((await get(`seriesId=${series}&index=0`)).status).toBe(404);
    expect(mock.sign).not.toHaveBeenCalled();
  });
});
