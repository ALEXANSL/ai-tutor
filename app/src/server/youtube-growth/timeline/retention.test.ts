import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const f = vi.hoisted(() => ({ session: {} as Record<string, unknown>, deck: null as unknown, starts: null as unknown, catalog: vi.fn(), open: vi.fn(), signed: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ getServerSecret: () => null }));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("../auth/connection", () => ({ openConnection: f.open, assertStillCurrent: async () => undefined }));
vi.mock("../catalog/known", () => ({ recentCatalog: f.catalog, readCatalog: f.catalog }));
vi.mock("@/server/decks/store", () => ({ getDeck: async () => f.deck }));
vi.mock("@/server/decks/video", () => ({ VIDEO_BUCKET: "video_lessons", videoPath: (a: string, b: string) => `${a}/${b}` }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => ({ storage: { from: () => ({ createSignedUrl: f.signed }) } }) }));
vi.mock("./mp4", () => ({ slideStarts: (_: unknown, slides: number) => slides === 3 ? f.starts : null }));

import { slideAt, slidesBetween, type Retention } from "@/lib/youtube-growth/contracts";
import { GET } from "@/app/api/parent/youtube-growth/[kind]/videos/[id]/retention/route";

// All ids and numbers are made up.
const VIDEO = "TEST0000001", CHANNEL = "UC" + "k".repeat(22), JOB = "11111111-1111-4111-8111-111111111111";
const source = { kind: "kids", jobId: JOB, title: "Піраміди", group: null, language: "uk", type: "lesson" };
const deck = (patch = {}) => ({ slides: [{}, {}, {}], generated: { plan: { slides: [{ heading: "Вступ" }, { heading: " " }, { heading: "Підсумок" }] } }, video: { state: "ready", at: "R1" }, youtube: { videoId: VIDEO, videoAt: "R1" }, ...patch });
const google = { duration: "PT1M", curve: [[0.25, 1.2, 0.6], [0.5, 0.8, 0.5], [0.75, 0.5, 0.4], [1, 0.3, 0.2]] as number[][], fail: false, file: 206, days: true };
let asked: string[] = [];
beforeEach(() => {
  asked = []; Object.assign(google, { duration: "PT1M", fail: false, file: 206, days: true });
  f.session = { kind: "user", role: "parent", familyId: "F1", appUserId: "U1" }; f.deck = deck(); f.starts = { starts: [0, 15, 45], duration: 60.4 };
  f.catalog.mockReset().mockResolvedValue({ lessons: new Map([[JOB, source]]), videos: new Map([[VIDEO, { ...source, videoId: VIDEO, format: "long" }]]) });
  f.open.mockReset().mockImplementation(async (_: string, kind: string) => ({ channel: { kind, channelId: CHANNEL }, version: "v", accessToken: "ACCESS" }));
  f.signed.mockReset().mockResolvedValue({ data: { signedUrl: "https://files.test/v.mp4" } });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input), q = url.searchParams; asked.push(url.hostname);
    if (url.hostname === "files.test") return new Response("x", { status: google.file });
    if (url.pathname.endsWith("/videos")) return Response.json({ items: [{ id: VIDEO, snippet: { title: "Т", publishedAt: "2026-11-01T10:00:00Z", channelId: CHANNEL }, contentDetails: { duration: google.duration } }] });
    const names = q.get("metrics")!.split(",");
    if (q.get("dimensions") === "day") return Response.json({ columnHeaders: ["day", ...names].map(name => ({ name })), rows: google.days ? [["2026-12-01", 2, 3, 1, 1, 0, 0]] : [] });
    if (google.fail) return Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 });
    expect(q.get("filters")).toBe(`video==${VIDEO}`);
    return Response.json({ columnHeaders: ["elapsedVideoTimeRatio", ...names].map(name => ({ name })), rows: google.curve });
  });
});
const get = async (kind = "kids", id = VIDEO) => { const res = await GET(new NextRequest("https://app.test/x?from=2026-12-01&to=2026-12-01"), { params: Promise.resolve({ kind, id }) }); return { status: res.status, body: await res.json() as { data: Retention; error?: { code: string } } }; };
const why = async () => { const { body } = await get(); expect(body.data.curve.state).toBe("ok"); return body.data.timeline.state === "none" ? body.data.timeline.why : "ok"; };

it("puts a border into the next slide and the end into the last one (Q15)", () => {
  const t = { durationMs: 60_000, slides: [0, 15_000, 45_000].map(startMs => ({ startMs })) };
  expect([0, 14_999, 15_000, 60_000, 0.75 * 60_000].map(p => slideAt(t, p)! + 1)).toEqual([1, 1, 2, 3, 3]);
  expect(slidesBetween(t, 14_000, 46_000)).toEqual([0, 1, 2]); expect(slidesBetween(t, 20_000, 30_000)).toEqual([1]);
  const opened = { durationMs: 60_000, slides: [{ startMs: 3000 }] };
  expect(slideAt(opened, 1000)).toBeNull(); expect(slidesBetween(opened, 0, 1000)).toEqual([]); expect(slidesBetween(opened, 0, 4000)).toEqual([0]);
});
describe("one video's curve and slides", () => {
  it("answers both within three Google requests and keeps a ratio over one (Q15)", async () => {
    const { status, body } = await get();
    expect(status).toBe(200); expect(asked.filter(h => h !== "files.test")).toHaveLength(3);
    expect(body.data.curve).toMatchObject({ report: { rows: [{ elapsedRatio: 0.25, cells: [{ value: 1.2 }, {}] }, {}, {}, {}] } });
    expect(body.data.timeline).toEqual({ state: "ok", durationMs: 60_400, slides: [{ startMs: 0, heading: "Вступ" }, { startMs: 15_000, heading: null }, { startMs: 45_000, heading: "Підсумок" }] });
  });
  it("keeps the curve without slides when the file is not surely the published one (Q16)", async () => {
    f.deck = deck({ video: { state: "ready", at: "R2" } }); expect(await why()).toBe("replaced");
    f.deck = deck({ youtube: { videoId: "TEST0000009", videoAt: "R1" } }); expect(await why()).toBe("replaced");
    f.deck = deck({ video: { state: "pending", at: "R1" } }); expect(await why()).toBe("replaced");
    f.deck = deck(); google.duration = "PT1M2S"; expect(await why()).toBe("other_length"); google.duration = "P0D"; expect(await why()).toBe("unknown_length");
    google.duration = "PT1M"; f.deck = deck({ slides: [{}, {}] }); expect(await why()).toBe("unreadable");
    f.deck = deck(); google.file = 200; expect(await why()).toBe("unreadable");
    f.signed.mockRejectedValue(new Error("storage")); expect(await why()).toBe("failed");
  });
  it("does not explain a foreign video, a Short or the other channel (Q14)", async () => {
    f.catalog.mockResolvedValue({ lessons: new Map(), videos: new Map() }); expect(await why()).toBe("not_ours");
    f.catalog.mockResolvedValue({ lessons: new Map([[JOB, source]]), videos: new Map([[VIDEO, { ...source, format: "short" }]]) }); expect(await why()).toBe("no_slides");
    f.catalog.mockResolvedValue({ lessons: new Map([[JOB, source]]), videos: new Map([[VIDEO, { ...source, kind: "adult" }]]) }); expect(await why()).toBe("not_ours");
  });
  it("keeps the slides when the curve fails, and draws nothing without days (Q16)", async () => {
    google.fail = true; expect((await get()).body.data).toMatchObject({ curve: { state: "failed", error: { code: "quota_exceeded" } }, timeline: { state: "ok" } });
    google.fail = false; google.days = false; expect((await get()).body.data).toMatchObject({ curve: { state: "ok", report: { rows: [] } } });
  });
  it("gives a guest and a child nothing, and refuses a made-up id (Q01)", async () => {
    expect((await get("kids", "bad id")).status).toBe(404);
    f.session = { kind: "user", role: "child", familyId: "F1", appUserId: "C", parentMode: "none" }; expect((await get()).status).toBe(403);
    f.session = { kind: "anonymous" }; expect((await get()).status).toBe(401); expect(asked).toHaveLength(0);
  });
});
