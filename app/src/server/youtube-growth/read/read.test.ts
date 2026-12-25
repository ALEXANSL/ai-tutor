import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const f = vi.hoisted(() => ({ session: {} as Record<string, unknown>, still: vi.fn(), open: vi.fn(), catalog: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ getServerSecret: () => null }));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("../auth/connection", () => ({ openConnection: f.open, assertStillCurrent: f.still }));
// No link by hand is stored. The rows themselves are checked in tests/db/growth-links.test.ts.
vi.mock("@/server/db/family-scope", () => ({ forFamily: () => { const q = { select: () => q, eq: () => q, returns: async () => ({ data: [], error: null }) }; return q; } }));
vi.mock("../catalog/known", () => ({ recentCatalog: f.catalog, readCatalog: f.catalog }));

import { addDays, listDays, type Overview } from "@/lib/youtube-growth/contracts";
import { GET } from "@/app/api/parent/youtube-growth/[kind]/overview/route";
import { GrowthAuthError } from "../auth/google";
import { readOverview } from "./overview";
import { seconds } from "./videos";

// All ids and numbers are made up.
const channel = (kind: string) => ({ kind, channelId: "UC" + (kind === "kids" ? "k" : "a").repeat(22) });
const BASIC = ["views", "estimatedMinutesWatched", "averageViewDuration", "averageViewPercentage", "subscribersGained", "subscribersLost"];
const period = { from: "2026-12-01", to: "2026-12-07" };
const lesson = { kind: "kids", jobId: "11111111-1111-4111-8111-111111111111", title: "Піраміди", group: "Історія", language: "uk" };
const catalog = { lessons: new Map([[lesson.jobId, { ...lesson, type: "lesson" }]]), videos: new Map([["TEST0000001", { ...lesson, videoId: "TEST0000001", type: "short", format: "short" }], ["TEST0000002", { ...lesson, videoId: "TEST0000002", type: "lesson", format: "long" }]]) };
const google = { videos: 3, lastDay: "2026-12-31", fail: "" as string, data: 200, slow: false, reach: true };
let asked: URL[] = [];
const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
  const url = new URL(input), q = url.searchParams; asked.push(url);
  if (google.slow) return new Promise<Response>((_, no) => init!.signal!.addEventListener("abort", () => no(init!.signal!.reason)));
  if (url.pathname.endsWith("/videos")) return Response.json({ items: q.get("id")!.split(",").map((id, i) => ({ id, snippet: { title: `Відео ${id}`, publishedAt: "2026-11-01T10:00:00Z", channelId: i === 2 ? "UC" + "z".repeat(22) : "UC" + "k".repeat(22) }, contentDetails: { duration: "PT2M" } })) }, { status: google.data });
  if (q.get("metrics")!.startsWith("videoThumbnail")) return !google.reach ? Response.json({ error: { errors: [{ reason: "badRequest" }] } }, { status: 400 })
    : google.fail === "reach" ? Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 }) : Response.json({ columnHeaders: q.get("metrics")!.split(",").map(name => ({ name })), rows: [[1200, 4.5]] });
  const dimension = q.get("dimensions"), key = dimension ?? "summary";
  if (google.fail === key) return Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 });
  const rows = dimension === "day" ? listDays({ from: q.get("startDate")!, to: q.get("endDate")! }).filter(d => d <= google.lastDay).map(d => [d, 2, 3, 1, 1, 0, 0])
    : dimension === "video" ? Array.from({ length: google.videos }, (_, i) => [`TEST${String(i + 1).padStart(7, "0")}`, 9, 1, 1, 1, 0, 0])
    : dimension ? [["YT_SEARCH", 4, 1]] : [[14, 21, 1, 1, 0, 0]];
  return Response.json({ columnHeaders: [...(dimension ? [dimension] : []), ...(dimension === "insightTrafficSourceType" ? BASIC.slice(0, 2) : BASIC)].map(name => ({ name })), rows });
}) as unknown as typeof fetch;

beforeEach(() => {
  asked = []; Object.assign(google, { videos: 3, lastDay: "2026-12-31", fail: "", data: 200, slow: false, reach: true });
  f.session = { kind: "user", role: "parent", familyId: "F1", appUserId: "U1" };
  f.catalog.mockReset().mockResolvedValue(catalog);
  f.still.mockReset().mockResolvedValue(undefined);
  f.open.mockReset().mockImplementation(async (_f: string, kind: string) => ({ channel: channel(kind), version: "v", accessToken: "ACCESS" }));
  vi.stubGlobal("fetch", fetchImpl); vi.spyOn(console, "error").mockImplementation(() => undefined); vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
const get = (kind: string, query = "from=2026-12-01&to=2026-12-07") => GET(new NextRequest(`https://app.test/x?${query}`), { params: Promise.resolve({ kind }) });
const analytics = () => asked.filter(u => u.hostname.startsWith("youtubeanalytics"));
const states = (o: Overview) => Object.fromEntries(Object.entries(o.sections).map(([k, s]) => [k, s?.state ?? null]));

describe("overview", () => {
  it("answers one channel within six and four requests, never stored on the way (Q28)", async () => {
    google.videos = 200;
    const res = await get("kids"), body = await res.json();
    expect(res.status).toBe(200); expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(analytics()).toHaveLength(6); expect(asked).toHaveLength(10);
    expect(vi.mocked(fetchImpl).mock.calls.every(c => c[1]?.cache === "no-store")).toBe(true);
    expect(body.data).toMatchObject({ kind: "kids", channelId: channel("kids").channelId, period });
    expect(body.data.sections.videos.report.rowScope).toBe("top");
    expect(body.meta).toMatchObject({ source: "analytics", completeness: "complete" });
  });
  it("reads 90 days and the 90 before them", async () => {
    google.lastDay = "2026-12-31";
    const long = { from: addDays(period.to, -89), to: period.to };
    const { data } = await readOverview("F1", "kids", long, fetchImpl);
    expect(states(data)).toEqual({ summary: "ok", previous: "ok", days: "ok", videos: "ok", traffic: "ok", reach: "ok" });
    expect(analytics()[0]!.searchParams.get("startDate")).toBe(addDays(long.from, -90));
  });
  it("moves a ready-made period on to the newest day Google has, and never exact dates", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-10T20:00:00Z"), toFake: ["Date"] });
    try {
      const read = async (lastDay: string, latest = "&latest=1") => { google.lastDay = lastDay; asked = []; return (await (await get("kids", `from=2026-12-01&to=2026-12-07${latest}`)).json()) as { data: Overview; meta: { completeness: string } }; };
      const newer = await read("2026-12-08");
      expect(newer.data.period).toEqual({ from: "2026-12-02", to: "2026-12-08" }); expect(newer.meta.completeness).toBe("complete");
      expect(newer.data.sections.previous).toMatchObject({ report: { requested: { from: "2026-11-25", to: "2026-12-01" } } });
      expect(analytics()).toHaveLength(6); expect(analytics()[0]!.searchParams.get("endDate")).toBe("2026-12-09");
      expect(analytics()[1]!.searchParams.get("endDate")).toBe("2026-12-08");
      expect((await read("2026-12-31")).data.period.to).toBe("2026-12-09");
      const late = await read("2026-12-05"); expect(late.data.period).toEqual(period); expect(late.meta.completeness).toBe("partial");
      expect((await read("2026-12-31", "")).data.period).toEqual(period); expect(analytics()[0]!.searchParams.get("endDate")).toBe("2026-12-07");
    } finally { vi.useRealTimers(); }
  });
  it("marks late days as missing and the totals as partial (Q09)", async () => {
    google.lastDay = "2026-12-05";
    const { data, meta } = await readOverview("F1", "kids", period, fetchImpl);
    expect(meta).toMatchObject({ completeness: "partial", coverage: { from: "2026-12-01", to: "2026-12-05" } });
    expect(data.sections.summary).toMatchObject({ report: { rows: [{ cells: [{ quality: "partial", value: 14 }, {}, {}, {}, {}, {}] }] } });
    expect(data.sections.previous).toMatchObject({ report: { rows: [{ cells: [{ quality: "available" }, {}, {}, {}, {}, {}] }] } });
  });
  it("fails part by part and puts no neighbour in its place (Q08)", async () => {
    google.fail = "insightTrafficSourceType";
    const { data } = await readOverview("F1", "adult", period, fetchImpl);
    expect(states(data)).toMatchObject({ traffic: "failed", summary: "ok", videos: "ok" });
    expect(data.sections.traffic).toMatchObject({ error: { code: "quota_exceeded" } });
  });
  it("shows the rest when Google gives no thumbnails, and logs that without a number", async () => {
    google.reach = false;
    expect(states((await readOverview("F1", "kids", period, fetchImpl)).data)).toMatchObject({ reach: null, summary: "ok" });
    google.reach = true;
    expect(states((await readOverview("F1", "adult", period, fetchImpl)).data)).toMatchObject({ reach: "ok" });
    expect(vi.mocked(console.warn).mock.calls).toEqual([["youtube growth reach", { kind: "kids", given: false }], ["youtube growth reach", { kind: "adult", given: true }]]);
    google.fail = "reach";
    expect((await readOverview("F1", "kids", period, fetchImpl)).data.sections.reach).toMatchObject({ state: "failed", error: { code: "quota_exceeded" } });
  });
  it("keeps the numbers when titles fail, and takes no title from another channel", async () => {
    const good = await readOverview("F1", "kids", period, fetchImpl);
    expect(good.data.cards.map(c => [c.videoId, c.format])).toEqual([["TEST0000001", "short"], ["TEST0000002", "long"]]);
    google.data = 403;
    const bad = await readOverview("F1", "kids", period, fetchImpl);
    expect(bad.data.cards).toEqual([]); expect(bad.data.sections.videos.state).toBe("ok");
  });
  it("reads a panel opened twice at once only once, and again the next time", async () => {
    const [a, b] = await Promise.all([readOverview("F1", "kids", period, fetchImpl), readOverview("F1", "kids", period, fetchImpl)]);
    expect(a).toBe(b); expect(analytics()).toHaveLength(6);
    await Promise.all([readOverview("F1", "kids", period, fetchImpl), readOverview("F2", "kids", period, fetchImpl), readOverview("F1", "adult", period, fetchImpl)]);
    expect(f.open).toHaveBeenCalledTimes(4);
  });
});

describe("what the videos were made from", () => {
  it("names the lesson, and leaves the rest without a guess", async () => {
    const { data } = await readOverview("F1", "kids", period, fetchImpl);
    expect(data.links).toEqual([["TEST0000001", "short"], ["TEST0000002", "lesson"]].map(([videoId, type]) => ({ videoId, type, lessonId: lesson.jobId, lessonTitle: "Піраміди", group: "Історія", language: "uk", by: "app" })));
  });
  it("does not explain the adult channel with the children's lessons (Q14)", async () => expect((await readOverview("F1", "adult", period, fetchImpl)).data.links).toEqual([]));
  it("shows the numbers when our catalogue fails, and says that it did", async () => {
    f.catalog.mockRejectedValue(new Error("db"));
    const { data } = await readOverview("F1", "kids", period, fetchImpl);
    expect(data.links).toBeNull(); expect(data.sections.videos.state).toBe("ok");
  });
});

describe("refusals", () => {
  it.each([[{ kind: "anonymous" }, 401], [{ kind: "user", role: "child", familyId: "F1", appUserId: "C", parentMode: "none" }, 403]])("gives a guest and a child nothing (Q01)", async (session, status) => {
    f.session = session; const res = await get("kids");
    expect(res.status).toBe(status); expect(Object.keys(await res.json())).toEqual(["error"]); expect(f.open).not.toHaveBeenCalled();
  });
  it("refuses a made-up channel and a wrong period before asking anybody", async () => {
    expect((await get("other")).status).toBe(404);
    for (const q of ["", "from=2026-12-07&to=2026-12-01", "from=2026-01-01&to=2026-12-01", "from=2026-12-01&to=2099-01-01"]) expect((await get("kids", q)).status).toBe(400);
    expect(f.open).not.toHaveBeenCalled();
  });
  it("answers a dead day report, a timeout and a changed key with an error, not with zeros (Q28, Q11)", async () => {
    google.fail = "day"; expect(await (await get("kids")).json()).toMatchObject({ error: { code: "quota_exceeded" } });
    google.fail = ""; f.still.mockRejectedValue(new GrowthAuthError("version_conflict"));
    expect((await get("kids")).status).toBe(409);
    google.slow = true;
    const real = AbortSignal.timeout.bind(AbortSignal), quick = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(5));
    expect(await (await get("kids")).json()).toMatchObject({ error: { code: "timeout" } }); quick.mockRestore();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/ACCESS|UCk|TEST0/);
  });
});

it("reads YouTube's lengths", () => {
  expect(["PT2M5S", "PT1H", "P1DT1S", "P0D", "x", undefined].map(seconds)).toEqual([125, 3600, 86_401, null, null, null]);
});
