import { readCell, type Overview } from "./youtube-growth/contracts";

const channelId = "UC" + "a".repeat(22);
/** Made-up numbers for tests. */
export function overview(change: Partial<Overview["sections"]> = {}): Overview {
  const period = { from: "2026-12-19", to: "2026-12-25" }, before = { from: "2026-12-12", to: "2026-12-18" };
  const base = (requested: typeof period) => ({
    source: "analytics" as const, kind: "kids" as const, channelId, requested, coverage: { ...requested, missingDays: [] }, timezone: "America/Los_Angeles",
    retrievedAt: "2026-12-28T09:00:00.000Z", revision: { mode: "live" as const }, rowScope: "all" as const, warnings: [],
  });
  const columns = [{ metric: "views" as const, unit: "count" as const }, { metric: "minutesWatched" as const, unit: "minutes" as const }, { metric: "subscribersGained" as const, unit: "count" as const }];
  const total = (requested: typeof period, values: number[]) =>
    ({ state: "ok" as const, report: { ...base(requested), profile: "summary" as const, columns, rows: [{ cells: values.map(v => readCell(v)) }] } });
  const one = [columns[0]!];
  return {
    kind: "kids", channelId, period, links: null,
    cards: [["aaaaaaaaaaa", "Дроби без страху"], ["bbbbbbbbbbb", "Стародавня Греція"]].map(([videoId, title]) =>
      ({ videoId: videoId!, title: title!, publishedAt: "2026-12-01T10:00:00.000Z", durationSeconds: 300, format: "long" as const })),
    sections: {
      summary: total(period, [120, 305, 2]), previous: total(before, [90, 200, 0]),
      days: { state: "ok", report: { ...base(period), profile: "day", columns: one, rows: [] } },
      videos: { state: "ok", report: { ...base(period), profile: "video", columns: one, rows: [{ videoId: "aaaaaaaaaaa", cells: [readCell(81)] }, { videoId: "bbbbbbbbbbb", cells: [readCell(22)] }] } },
      traffic: { state: "ok", report: { ...base(period), profile: "traffic", columns: one, rows: [{ trafficSource: "YT_SEARCH", cells: [readCell(63)] }, { trafficSource: "NEW_CODE", cells: [readCell(4)] }] } },
      reach: null, ...change,
    },
  };
}
