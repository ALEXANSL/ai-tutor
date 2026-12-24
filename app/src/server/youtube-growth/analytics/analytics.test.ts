import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({ getServerSecret: () => null }));
import { completenessOf } from "@/lib/youtube-growth/contracts";
import type { GrowthAccess } from "../auth/connection";
import { queryReport } from "./client";
import { readDays, readReach, readRetention, readSummary, readTraffic, readVideos, sliceDays } from "./reports";

// All ids and numbers are made up.
const access: GrowthAccess = { channel: { kind: "kids", channelId: "UC" + "k".repeat(22) }, version: "v", accessToken: "ACCESS" };
const period = { from: "2026-12-01", to: "2026-12-03" };
const full = { period, coverage: { ...period, missingDays: [] } };
const BASIC = ["views", "estimatedMinutesWatched", "averageViewDuration", "averageViewPercentage", "subscribersGained", "subscribersLost"];
const reply = (names: string[], rows?: unknown[][]) => Response.json({ columnHeaders: names.map(name => ({ name })), ...(rows ? { rows } : {}) });
const google = (...answers: (Response | (() => Response))[]) => {
  const urls: URL[] = [];
  const fetchImpl = vi.fn(async (url: string) => { urls.push(new URL(url)); const a = answers[Math.min(urls.length, answers.length) - 1]!; return typeof a === "function" ? a() : a; }) as unknown as typeof fetch;
  return { urls, options: { fetchImpl, wait: vi.fn(async () => undefined) } };
};
const failure = (status: number, reason = "", headers?: HeadersInit) => () => Response.json({ error: { message: "secret project 123", errors: [{ reason }] } }, { status, headers });

describe("profiles", () => {
  it("asks for one verified channel and one grain at a time", async () => {
    const g = google(() => reply(["day", "video", "insightTrafficSourceType", "elapsedVideoTimeRatio", ...BASIC, "audienceWatchRatio", "relativeRetentionPerformance"]));
    await readDays(access, period, g.options); await readSummary(access, full, g.options); await readVideos(access, full, g.options);
    await readTraffic(access, full, g.options); await readRetention(access, full, "TEST0000001", g.options);
    expect(g.urls.every(u => u.searchParams.get("ids") === `channel==${access.channel.channelId}`)).toBe(true);
    expect(g.urls.map(u => u.searchParams.get("dimensions"))).toEqual(["day", null, "video", "insightTrafficSourceType", "elapsedVideoTimeRatio"]);
    expect(g.urls.map(u => u.searchParams.get("filters"))).toEqual([null, null, null, null, "video==TEST0000001"]);
    expect(g.urls[2]!.searchParams.get("maxResults")).toBe("200");
  });
  it("finds columns by name, ignores unknown ones and marks an absent one as missing", async () => {
    const g = google(reply(["subscribersLost", "brandNew", "views"], [[1, 99, 31]]));
    const { rows: [row], columns } = await readSummary(access, full, g.options);
    expect(columns.map(c => c.metric)[0]).toBe("views");
    expect(row!.cells.map(c => c.value)).toEqual([31, null, null, null, null, 1]);
    expect(row!.cells[1]!.quality).toBe("missing");
  });
  it("says when the list of videos is cut", async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => [`TEST${String(i).padStart(7, "0")}`, 1, 1, 1, 1, 0, 0]);
    expect((await readVideos(access, full, google(reply(["video", ...BASIC], rows(200))).options)).rowScope).toBe("top");
    expect((await readVideos(access, full, google(reply(["video", ...BASIC], rows(3))).options)).rowScope).toBe("all");
  });
  it("keeps one curve for one video, above 1 too", async () => {
    const g = google(reply(["elapsedVideoTimeRatio", "audienceWatchRatio", "relativeRetentionPerformance"], [[0.01, 1.2, 0.5], [0.02, 0.9, 0.4]]));
    const curve = await readRetention(access, full, "TEST0000001", g.options);
    expect(curve.videoId).toBe("TEST0000001"); expect(curve.rows[0]!.cells[0]!.value).toBe(1.2);
    await expect(readRetention(access, full, "TEST0000001,TEST0000002", g.options)).rejects.toMatchObject({ code: "invalid_data" });
    expect(g.urls).toHaveLength(1);
  });
});

describe("coverage", () => {
  const day = (date: string, views: number) => [date, views, 1, 1, 1, 0, 0];
  it("takes a late or skipped day for a gap, and the totals for partial", async () => {
    const days = await readDays(access, period, google(reply(["day", ...BASIC], [day("2026-12-01", 0), day("2026-12-02", 5)])).options);
    expect(days.coverage).toEqual({ from: "2026-12-01", to: "2026-12-02", missingDays: [] });
    expect(days.rows[0]!.cells[0]).toEqual({ quality: "zero", value: 0 });
    const total = await readSummary(access, { period, coverage: days.coverage }, google(reply(BASIC, [[5, 1, 1, 1, 0, 0]])).options);
    expect(total.rows[0]!.cells[0]).toEqual({ quality: "partial", value: 5 });
    const gap = await readDays(access, period, google(reply(["day", ...BASIC], [day("2026-12-01", 1), day("2026-12-03", 5)])).options);
    expect(gap.coverage!.missingDays).toEqual(["2026-12-02"]);
  });
  it("has no numbers, and asks for no totals, when no day has arrived", async () => {
    const days = await readDays(access, period, google(reply(["day", ...BASIC])).options), g = google(reply(BASIC, [[0, 0, 0, 0, 0, 0]]));
    expect(completenessOf(days)).toBe("none");
    expect((await readSummary(access, { period, coverage: days.coverage }, g.options)).rows).toEqual([]); expect(g.urls).toEqual([]);
  });
  it("splits one answer into now and before", async () => {
    const both = await readDays(access, period, google(reply(["day", ...BASIC], [day("2026-12-01", 1), day("2026-12-02", 2), day("2026-12-03", 3)])).options);
    expect(sliceDays(access, both, { from: "2026-12-02", to: "2026-12-03" }).rows.map(r => r.cells[0]!.value)).toEqual([2, 3]);
    expect(() => sliceDays(access, both, { from: "2026-11-30", to: "2026-12-01" })).toThrow();
  });
});

describe("failures", () => {
  const input = { channelId: access.channel.channelId, startDate: period.from, endDate: period.to, metrics: ["views"] };
  it.each([
    [401, "", "needs_auth"], [403, "quotaExceeded", "quota_exceeded"], [403, "insufficientPermissions", "missing_scope"],
    [403, "accessNotConfigured", "api_disabled"], [403, "forbidden", "wrong_channel"], [400, "badRequest", "invalid_data"],
  ])("does not repeat %i %s", async (status, reason, code) => {
    const g = google(failure(status, reason));
    const error = await queryReport("ACCESS", input, g.options).catch(e => e as Error);
    expect(error).toMatchObject({ code }); expect(String(error)).not.toContain("secret"); expect(g.urls).toHaveLength(1);
  });
  it("repeats a passing failure once, and only when Google asks for a short wait", async () => {
    const good = google(failure(503), reply(["views"], [[1]]));
    expect((await queryReport("ACCESS", input, good.options)).rows).toEqual([[1]]);
    const bad = google(failure(503)); await expect(queryReport("ACCESS", input, bad.options)).rejects.toMatchObject({ code: "source_unavailable" }); expect(bad.urls).toHaveLength(2);
    const long = google(failure(429, "", { "retry-after": "30" }));
    await expect(queryReport("ACCESS", input, long.options)).rejects.toMatchObject({ code: "rate_limited", retryAfterSeconds: 30 }); expect(long.urls).toHaveLength(1);
  });
  it("reports a timeout and a broken answer as such", async () => {
    const slow = vi.fn(async () => { throw new DOMException("late", "TimeoutError"); }) as unknown as typeof fetch;
    await expect(queryReport("ACCESS", input, { fetchImpl: slow })).rejects.toMatchObject({ code: "timeout" });
    for (const body of [{}, { columnHeaders: [{ name: "views" }], rows: [[1, 2]] }, { columnHeaders: [{ name: "views" }], rows: "x" }])
      await expect(queryReport("ACCESS", input, google(Response.json(body)).options)).rejects.toMatchObject({ code: "invalid_data" });
    await expect(readSummary(access, full, google(reply(BASIC, [["many", 1, 1, 1, 0, 0]])).options)).rejects.toMatchObject({ code: "invalid_data" });
  });
  it("tells thumbnails Google does not give from a failure to ask", async () => {
    const REACH = ["videoThumbnailImpressions", "videoThumbnailImpressionsClickRate"], g = google(reply(REACH, [[1200, 4.5]]));
    const given = await readReach(access, full, g.options);
    expect(given!.columns.map(c => c.metric)).toEqual(["impressions", "impressionsCtr"]); expect(given!.rows[0]!.cells.map(c => c.value)).toEqual([1200, 4.5]);
    expect(g.urls[0]!.searchParams.get("metrics")).toBe(REACH.join(","));
    expect(await readReach(access, full, google(failure(400, "badRequest")).options)).toBeNull();
    expect(await readReach(access, full, google(reply(["views"], [[3]])).options)).toBeNull();
    await expect(readReach(access, full, google(failure(403, "quotaExceeded")).options)).rejects.toMatchObject({ code: "quota_exceeded" });
    const idle = google(reply(REACH)); expect((await readReach(access, { period, coverage: null }, idle.options))!.rows).toEqual([]); expect(idle.urls).toHaveLength(0);
  });
});
