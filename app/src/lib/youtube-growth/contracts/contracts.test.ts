import { describe, expect, it } from "vitest";
import {
  canFilterByDay, cellSchema, checkReport, completenessOf, connectionViewSchema, disconnectInput, errorCodeSchema, errorSchema, growthError, httpStatus, lastDays, lastFinishedDay,
  listDays, metaOf, metaSchema, overviewSchema, periodDays, previousPeriod, readCell, replySchema, reportSchema, requestedPeriodSchema,
  storedRevisionSchema, whyNotComparable, type Channel, type Report,
} from "./index";

// All ids and numbers are made up.
const K: Channel = { kind: "kids", channelId: "UC" + "k".repeat(22) };
const A: Channel = { kind: "adult", channelId: "UC" + "a".repeat(22) };
const REQUEST = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-10T12:00:00Z");
const week = { from: "2026-12-01", to: "2026-12-07" };
const full = { ...week, missingDays: [] as string[] };
const views = [{ metric: "views", unit: "count" }];

const base = {
  ...K, source: "analytics", requested: week, coverage: full, timezone: "America/Los_Angeles", retrievedAt: "2026-12-09T10:00:00Z",
  revision: { mode: "live" }, rowScope: "all", columns: views, warnings: [] as string[],
};
const summary = (over: object = {}) => ({ ...base, profile: "summary", rows: [{ cells: [readCell(31)] }], ...over });
const days = (over: object = {}) => ({ ...base, profile: "day", rows: listDays(week).map((date, i) => ({ date, cells: [readCell(i)] })), ...over });
const studio = (over: object) => ({ ...base, source: "studio", timezone: null, warnings: ["unknown_timezone"], ...over });
const problems = (input: unknown) => reportSchema.safeParse(input).error?.issues.map(i => i.message) ?? [];
const parsed = (input: unknown): Report => reportSchema.parse(input);

describe("cell", () => {
  it("keeps a gap apart from a zero", () => {
    expect(readCell(undefined)).toEqual({ quality: "missing", value: null });
    expect(readCell(0)).toEqual({ quality: "zero", value: 0 });
    expect(readCell(0, true)).toEqual({ quality: "partial", value: 0 });
    for (const bad of [
      { quality: "missing", value: 0 }, { quality: "zero", value: null }, { quality: "available", value: 0 },
      { quality: "available", value: null }, { quality: "suppressed", value: null }, { quality: "available", value: NaN },
    ]) expect(cellSchema.safeParse(bad).success).toBe(false);
  });
});

describe("Q04: the levels of a Studio export", () => {
  const studioWeek = { requested: week, coverage: full };
  it("keeps the total, the videos, the chart and the days as separate reports", () => {
    const columns = [{ metric: "views", unit: "count" }, { metric: "subscribersStudio", unit: "count" }, { metric: "impressionsCtr", unit: "percent" }];
    const total = parsed(studio({ ...studioWeek, profile: "studio_total", columns, rows: [{ cells: [readCell(31), readCell(3), readCell(0.8)] }] }));
    const videos = parsed(studio({ ...studioWeek, profile: "studio_videos", columns, rows: [
      { videoId: "TEST0000001", cells: [readCell(20), readCell(1), readCell(0.5)] },
      { videoId: "TEST0000002", cells: [readCell(10), readCell(null), readCell(1.25)] },
    ] }));
    expect(total.rows[0]?.cells[0]?.value).toBe(31);
    expect(videos.rows.map(r => r.cells[0]?.value)).toEqual([20, 10]);
    expect(videos.rows[1]?.cells[1]).toEqual({ quality: "missing", value: null });
    expect(whyNotComparable(total, videos, NOW)).toBe("other_profile");
  });
  it("never takes the chart for the whole channel", () => {
    const chart = studio({ profile: "studio_chart", rows: [{ date: "2026-12-03", videoId: "TEST0000001", cells: [readCell(12)] }] });
    expect(problems(chart)).toContain("the Studio chart is always a subset");
    expect(problems({ ...chart, rowScope: "subset", warnings: ["unknown_timezone", "top_rows_only"] })).toEqual([]);
  });
  it("rejects rows of another grain", () => {
    expect(reportSchema.safeParse(summary({ rows: [{ date: "2026-12-01", cells: [readCell(1)] }] })).success).toBe(false);
    expect(problems(summary({ rows: [{ cells: [readCell(1)] }, { cells: [readCell(2)] }] }))).toContain("a channel total has one row");
  });
});

describe("Q09: calendar and gaps", () => {
  it("counts calendar days across both clock changes", () => {
    expect(periodDays({ from: "2026-03-05", to: "2026-03-11" })).toBe(7);
    expect(listDays({ from: "2026-10-31", to: "2026-11-02" })).toEqual(["2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(previousPeriod(week)).toEqual({ from: "2026-11-24", to: "2026-11-30" });
    // 07:30 UTC is still the day before in Pacific standard time, and already the same day in summer time.
    expect(lastFinishedDay(new Date("2026-03-08T07:30:00Z"))).toBe("2026-03-06");
    expect(lastFinishedDay(new Date("2026-03-09T07:30:00Z"))).toBe("2026-03-08");
    expect(lastDays(7, new Date("2026-03-12T20:00:00Z"))).toEqual({ from: "2026-03-05", to: "2026-03-11" });
  });
  it("limits a request to 90 days and real dates", () => {
    expect(requestedPeriodSchema.safeParse(lastDays(90, NOW)).success).toBe(true);
    for (const bad of [lastDays(91, NOW), { from: "2026-12-07", to: "2026-12-01" }, { from: "2026-02-30", to: "2026-03-01" }])
      expect(requestedPeriodSchema.safeParse(bad).success).toBe(false);
  });
  it("marks a late last day as a partial period, not a zero", () => {
    const coverage = { from: "2026-12-01", to: "2026-12-06", missingDays: [] };
    const late = days({ coverage, rows: days().rows.slice(0, 6) });
    expect(completenessOf(parsed(late))).toBe("partial");
    expect(problems(days({ coverage }))).toContain("a value lies outside the covered days");
    expect(problems(summary({ coverage }))).toContain("a total over part of the period must be marked partial");
    expect(problems(summary({ coverage, rows: [{ cells: [readCell(31, true)] }] }))).toEqual([]);
    expect(problems(summary({ rows: [{ cells: [readCell(31, true)] }] }))).toContain("a full period can't be marked partial");
  });
  it("needs every covered day to have a row or a missing mark", () => {
    const rows = days().rows.filter(r => r.date !== "2026-12-03");
    expect(problems(days({ rows }))).toContain("a covered day has neither a row nor a missing mark");
    expect(problems(days({ rows, coverage: { ...week, missingDays: ["2026-12-03"] } }))).toEqual([]);
    expect(problems(days({ coverage: { ...week, missingDays: ["2026-12-03"] } }))).toContain("a value lies outside the covered days");
  });
  it("has no values when nothing is covered", () => {
    expect(problems(summary({ coverage: null }))).toContain("a value lies outside the covered days");
    expect(completenessOf(parsed(summary({ coverage: null, rows: [] })))).toBe("none");
  });
});

describe("Q12: a source that lacks a metric", () => {
  const ctr = [{ metric: "impressionsCtr", unit: "percent" }];
  it("shows an unsupported CTR without a number", () => {
    expect(problems(summary({ columns: ctr, rows: [{ cells: [{ quality: "unsupported", value: null }] }] }))).toEqual([]);
    expect(reportSchema.safeParse(summary({ columns: ctr, rows: [{ cells: [{ quality: "unsupported", value: 0 }] }] })).success).toBe(false);
  });
  it("accepts the same metric from Studio under the Studio name", () => {
    const report = parsed(studio({ profile: "studio_total", columns: ctr, rows: [{ cells: [readCell(0.7)] }] }));
    expect(metaSchema.parse(metaOf(report, REQUEST))).toMatchObject({ source: "studio", completeness: "complete" });
  });
  it("rejects a wrong unit, a foreign metric and impossible numbers", () => {
    expect(problems(summary({ columns: [{ metric: "minutesWatched", unit: "hours" }] }))).toContain("minutesWatched is measured in minutes");
    expect(problems(summary({ columns: [{ metric: "hoursWatched", unit: "hours" }] }))).toContain("analytics does not report hoursWatched");
    expect(problems(summary({ columns: ctr, rows: [{ cells: [readCell(101)] }] }))).toContain("impressionsCtr can't exceed 100");
    expect(problems(summary({ rows: [{ cells: [readCell(1.5)] }] }))).toContain("views must be a whole number");
    expect(problems(summary({ rows: [{ cells: [readCell(-1)] }] }))).toContain("views can't be negative");
    expect(problems(summary({ rows: [{ cells: [readCell(1), readCell(2)] }] }))).toContain("every column needs a cell");
  });
  it("keeps retention above 1 and apart from other metrics", () => {
    const curve = { ...base, profile: "retention", videoId: "TEST0000001", columns: [{ metric: "audienceWatchRatio", unit: "ratio" }] };
    expect(parsed({ ...curve, rows: [{ elapsedRatio: 0.01, cells: [readCell(1.2)] }] }).rows[0]?.cells[0]?.value).toBe(1.2);
    expect(problems({ ...curve, columns: views, rows: [] })).toContain("views does not belong to retention");
  });
});

describe("Q25: sources are never joined", () => {
  const now = parsed(summary());
  const before = (over: object = {}) => parsed(summary({ requested: previousPeriod(week), coverage: { ...previousPeriod(week), missingDays: [] }, ...over }));
  it("compares equal full periods of one source", () => expect(whyNotComparable(now, before(), NOW)).toBeNull());
  it("explains every refusal", () => {
    const studioTotal = parsed(studio({ profile: "studio_total", rows: [{ cells: [readCell(31)] }] }));
    expect(whyNotComparable(now, studioTotal, NOW)).toBe("other_source");
    expect(whyNotComparable(now, before(A), NOW)).toBe("other_channel");
    expect(whyNotComparable(now, before({ retrievedAt: "2026-11-01T00:00:00Z" }), NOW)).toBe("too_old");
    const short = { from: "2026-11-24", to: "2026-11-25" };
    expect(whyNotComparable(now, parsed(summary({ requested: short, coverage: { ...short, missingDays: [] } })), NOW)).toBe("other_length");
    expect(whyNotComparable(now, before({ coverage: { from: "2026-11-25", to: "2026-11-30", missingDays: [] }, rows: [{ cells: [readCell(9, true)] }] }), NOW)).toBe("incomplete");
  });
  it("offers the day filter only where video days exist", () => {
    expect(["video", "studio_videos", "studio_chart", "reach"].map(p => canFilterByDay(p as Report["profile"]))).toEqual([false, false, true, true]);
  });
  it("rejects API days in another time zone and a hidden unknown one", () => {
    expect(problems(summary({ timezone: "Europe/Kyiv" }))).toContain("API days are Pacific days");
    expect(problems(studio({ profile: "studio_total", warnings: [], rows: [] }))).toContain("an unknown time zone needs a warning");
  });
});

describe("channel", () => {
  it("rejects another channel before looking at its numbers", () => {
    expect(checkReport(summary(), K).ok).toBe(true);
    expect(checkReport({ ...summary(A), rows: "broken" }, K)).toEqual({ ok: false, code: "wrong_channel" });
    expect(checkReport(summary({ channelId: A.channelId }), K)).toEqual({ ok: false, code: "wrong_channel" });
    expect(checkReport(summary({ rows: "broken" }), K)).toEqual({ ok: false, code: "invalid_data" });
    expect(checkReport(null, K)).toEqual({ ok: false, code: "invalid_data" });
  });
  const failed = { state: "failed", error: growthError("timeout", REQUEST) };
  const overview = (sections: object = {}) => ({ ...K, period: week, cards: [], links: null, sections: { summary: { state: "ok", report: summary() }, previous: failed, days: { state: "ok", report: days() }, videos: failed, traffic: failed, reach: null, ...sections } });
  it("lets one part of an overview fail alone", () => expect(overviewSchema.safeParse(overview()).success).toBe(true));
  it("rejects a part of another channel, profile or period", () => {
    for (const report of [summary(A), days(), summary({ requested: previousPeriod(week), coverage: { ...previousPeriod(week), missingDays: [] } })])
      expect(overviewSchema.safeParse(overview({ summary: { state: "ok", report } })).success).toBe(false);
    expect(overviewSchema.safeParse(overview({ previous: { state: "ok", report: summary() } })).success).toBe(false);
  });
});

describe("connection", () => {
  const view = { kind: "kids", state: "connected", channelTitle: "Канал", verifiedAt: "2026-12-01T00:00:00Z", version: REQUEST, canManage: true };
  it("never carries the key to the browser", () => {
    expect(connectionViewSchema.safeParse(view).success).toBe(true);
    expect(connectionViewSchema.safeParse({ ...view, token: "sealed" }).success).toBe(false);
    expect(connectionViewSchema.safeParse({ ...view, version: null }).success).toBe(false);
  });
  it("asks for a confirmation of its own before revoking", () => {
    expect(disconnectInput.safeParse({ mode: "off", version: REQUEST }).success).toBe(true);
    expect(disconnectInput.safeParse({ mode: "revoke", version: REQUEST }).success).toBe(false);
    expect(disconnectInput.safeParse({ mode: "revoke", version: REQUEST, confirmed: true }).success).toBe(true);
  });
});

describe("errors and revisions", () => {
  it("has a safe text and an HTTP status for every code", () => {
    for (const code of errorCodeSchema.options) {
      expect(errorSchema.safeParse(growthError(code, REQUEST, 60)).success).toBe(true);
      expect([400, 401, 403, 404, 409, 413, 422, 429, 503]).toContain(httpStatus(code));
    }
  });
  it("does not let a raw source message through", () => {
    const leaked = { ...growthError("source_unavailable", REQUEST), message: "invalid_grant ya29.secret" };
    expect(errorSchema.safeParse(leaked).success).toBe(false);
    expect(replySchema(reportSchema).safeParse({ error: leaked }).success).toBe(false);
  });
  it("shows only a committed revision and expires API data within 30 days", () => {
    const stored = { revision: 1, checksum: "a".repeat(64), source: "analytics", status: "committed", active: true, retrievedAt: "2026-12-01T00:00:00Z", expiresAt: "2026-12-31T00:00:00Z" };
    expect(storedRevisionSchema.safeParse(stored).success).toBe(true);
    expect(storedRevisionSchema.safeParse({ ...stored, status: "staged" }).success).toBe(false);
    expect(storedRevisionSchema.safeParse({ ...stored, expiresAt: "2026-12-31T00:00:01Z" }).success).toBe(false);
    expect(storedRevisionSchema.safeParse({ ...stored, expiresAt: null }).success).toBe(false);
    expect(storedRevisionSchema.safeParse({ ...stored, source: "studio", expiresAt: null }).success).toBe(true);
  });
});
