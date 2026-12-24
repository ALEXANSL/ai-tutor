import "server-only";
import {
  YOUTUBE_TIMEZONE, checkReport, contains, listDays, metricInfo, readCell, type Cell, type Metric, type Period, type Report, type ReportOf,
} from "@/lib/youtube-growth/contracts";
import type { GrowthAccess } from "../auth/connection";
import { GrowthAuthError } from "../auth/google";
import { queryReport, type QueryOptions, type QueryResult } from "./client";

/** Google's name of every metric we ask for. */
const API_NAME = {
  views: "views", minutesWatched: "estimatedMinutesWatched", averageViewDuration: "averageViewDuration", averageViewPercentage: "averageViewPercentage",
  subscribersGained: "subscribersGained", subscribersLost: "subscribersLost",
  impressions: "videoThumbnailImpressions", impressionsCtr: "videoThumbnailImpressionsClickRate",
  audienceWatchRatio: "audienceWatchRatio", relativeRetention: "relativeRetentionPerformance",
} as const satisfies Partial<Record<Metric, string>>;
type AnalyticsMetric = keyof typeof API_NAME;

const BASIC: AnalyticsMetric[] = ["views", "minutesWatched", "averageViewDuration", "averageViewPercentage", "subscribersGained", "subscribersLost"];
export const MAX_VIDEO_ROWS = 200;
type Coverage = Report["coverage"];
type LiveProfile = "summary" | "day" | "video" | "traffic" | "retention";

/** One set of metrics and dimensions per profile: Google allows only certain pairs, and other mixes would change the grain. */
const PROFILES: Record<LiveProfile, { metrics: AnalyticsMetric[]; dimension?: string; sort?: string; maxResults?: number }> = {
  summary: { metrics: BASIC },
  day: { metrics: BASIC, dimension: "day", sort: "day" },
  video: { metrics: BASIC, dimension: "video", sort: "-views", maxResults: MAX_VIDEO_ROWS },
  traffic: { metrics: ["views", "minutesWatched"], dimension: "insightTrafficSourceType", sort: "-views" },
  retention: { metrics: ["audienceWatchRatio", "relativeRetention"], dimension: "elapsedVideoTimeRatio", sort: "elapsedVideoTimeRatio" },
};

const query = (access: GrowthAccess, profile: LiveProfile, period: Period, filters: string | undefined, options: QueryOptions) => {
  const { metrics, dimension, sort, maxResults } = PROFILES[profile];
  return queryReport(access.accessToken, {
    channelId: access.channel.channelId, startDate: period.from, endDate: period.to, metrics: metrics.map(m => API_NAME[m]), dimensions: dimension, sort, maxResults, filters,
  }, options);
};

/** Columns are found by name. An absent one becomes a gap and an unknown one is ignored, so an order change can't swap numbers. */
function table(result: QueryResult, metrics: AnalyticsMetric[], dimension: string | undefined, partial: boolean) {
  const at = metrics.map(m => result.headers.indexOf(API_NAME[m])), key = dimension ? result.headers.indexOf(dimension) : -1;
  if (dimension && key < 0) throw new GrowthAuthError("invalid_data");
  return result.rows.map(row => ({
    key: key < 0 ? null : row[key] ?? null,
    cells: at.map((i): Cell => {
      const raw = i < 0 ? null : row[i] ?? null;
      if (typeof raw === "string") throw new GrowthAuthError("invalid_data");
      return readCell(raw, partial);
    }),
  }));
}

const columns = (metrics: AnalyticsMetric[]) => metrics.map(metric => ({ metric, unit: metricInfo(metric).unit }));

function finish<P extends LiveProfile>(access: GrowthAccess, profile: P, period: Period, coverage: Coverage, rows: unknown[], extra: { rowScope?: "top"; videoId?: string; metrics?: AnalyticsMetric[] } = {}): ReportOf<P> {
  const checked = checkReport({
    ...access.channel, profile, source: "analytics", requested: period, coverage, timezone: YOUTUBE_TIMEZONE, retrievedAt: new Date().toISOString(),
    revision: { mode: "live" }, rowScope: extra.rowScope ?? "all", columns: columns(extra.metrics ?? PROFILES[profile].metrics), rows,
    warnings: extra.rowScope === "top" ? ["top_rows_only"] : [], ...(extra.videoId ? { videoId: extra.videoId } : {}),
  }, access.channel);
  if (!checked.ok) throw new GrowthAuthError(checked.code);
  return checked.value as ReportOf<P>;
}

/** The days Google answered for. A day it left out is missing, not a zero. */
export function coverageOf(period: Period, dates: Iterable<string>): Coverage {
  const known = new Set(dates), inside = listDays(period).filter(d => known.has(d));
  const from = inside[0], to = inside.at(-1);
  return from && to ? { from, to, missingDays: listDays({ from, to }).filter(d => !known.has(d)) } : null;
}

export async function readDays(access: GrowthAccess, period: Period, options: QueryOptions = {}): Promise<ReportOf<"day">> {
  const rows = table(await query(access, "day", period, undefined, options), PROFILES.day.metrics, "day", false);
  return finish(access, "day", period, coverageOf(period, rows.map(r => String(r.key))), rows.map(r => ({ date: r.key, cells: r.cells })));
}
/** Cuts a shorter period out of a day report, so "now" and "before" can share one request. */
export function sliceDays(access: GrowthAccess, days: ReportOf<"day">, period: Period): ReportOf<"day"> {
  if (!contains(days.requested, period)) throw new GrowthAuthError("invalid_data");
  const rows = days.rows.filter(r => period.from <= r.date && r.date <= period.to);
  return finish(access, "day", period, coverageOf(period, rows.map(r => r.date)), rows);
}

/**
 * Totals don't say which days they include, so the coverage comes from the day report of the same period.
 * Without any day there is nothing to total, so Google is not asked and the result has no numbers.
 */
type Total = { period: Period; coverage: Coverage };
const isPartial = ({ period, coverage }: Total) => !coverage || coverage.from !== period.from || coverage.to !== period.to || coverage.missingDays.length > 0;

export async function readSummary(access: GrowthAccess, total: Total, options: QueryOptions = {}): Promise<ReportOf<"summary">> {
  if (!total.coverage) return finish(access, "summary", total.period, null, []);
  const rows = table(await query(access, "summary", total.period, undefined, options), BASIC, undefined, isPartial(total));
  return finish(access, "summary", total.period, total.coverage, rows.map(r => ({ cells: r.cells })));
}
export async function readVideos(access: GrowthAccess, total: Total, options: QueryOptions = {}): Promise<ReportOf<"video">> {
  if (!total.coverage) return finish(access, "video", total.period, null, []);
  const rows = table(await query(access, "video", total.period, undefined, options), BASIC, "video", isPartial(total));
  return finish(access, "video", total.period, total.coverage, rows.map(r => ({ videoId: r.key, cells: r.cells })), rows.length >= MAX_VIDEO_ROWS ? { rowScope: "top" } : {});
}
export async function readTraffic(access: GrowthAccess, total: Total, options: QueryOptions = {}): Promise<ReportOf<"traffic">> {
  if (!total.coverage) return finish(access, "traffic", total.period, null, []);
  const rows = table(await query(access, "traffic", total.period, undefined, options), PROFILES.traffic.metrics, "insightTrafficSourceType", isPartial(total));
  return finish(access, "traffic", total.period, total.coverage, rows.map(r => ({ trafficSource: r.key, cells: r.cells })));
}
/** One curve of one video. Google returns nothing useful for several at once. */
export async function readRetention(access: GrowthAccess, total: Total, videoId: string, options: QueryOptions = {}): Promise<ReportOf<"retention">> {
  if (!/^[\w-]{11}$/.test(videoId)) throw new GrowthAuthError("invalid_data");
  if (!total.coverage) return finish(access, "retention", total.period, null, [], { videoId });
  const rows = table(await query(access, "retention", total.period, `video==${videoId}`, options), PROFILES.retention.metrics, "elapsedVideoTimeRatio", isPartial(total));
  return finish(access, "retention", total.period, total.coverage, rows.map(r => ({ elapsedRatio: r.key, cells: r.cells })), { videoId });
}

const REACH: AnalyticsMetric[] = ["impressions", "impressionsCtr"];
/**
 * Thumbnail impressions and CTR of the whole channel, asked apart from the other totals: Google refuses a whole request
 * over one metric it does not know. Null means that it does not give them to us, which is neither a zero nor a failure.
 */
export async function readReach(access: GrowthAccess, total: Total, options: QueryOptions = {}): Promise<ReportOf<"summary"> | null> {
  if (!total.coverage) return finish(access, "summary", total.period, null, [], { metrics: REACH });
  let result: QueryResult;
  try {
    result = await queryReport(access.accessToken, { channelId: access.channel.channelId, startDate: total.period.from, endDate: total.period.to, metrics: REACH.map(m => API_NAME[m]) }, options);
  } catch (e) {
    // "Unknown metric" is a plain 400. Any other failure says nothing about the metric.
    if (e instanceof GrowthAuthError && e.code === "invalid_data") return null;
    throw e;
  }
  if (!result.headers.includes(API_NAME.impressions)) return null;
  const rows = table(result, REACH, undefined, isPartial(total));
  return finish(access, "summary", total.period, total.coverage, rows.map(r => ({ cells: r.cells })), { metrics: REACH });
}
