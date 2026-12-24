import { z } from "zod";
import { cellSchema, type Cell } from "./cell";
import { metricInfo, metricSchema, sourceSchema, unitSchema, valueProblem, type Metric, type Source } from "./metrics";
import { YOUTUBE_TIMEZONE, calendarDate, contains, listDays, periodDays, periodSchema, samePeriod, type Period } from "./period";

export const kindSchema = z.enum(["kids", "adult"]);
export type Kind = z.infer<typeof kindSchema>;
export const channelIdSchema = z.string().regex(/^UC[\w-]{22}$/);
/** Case matters. */
export const videoIdSchema = z.string().regex(/^[\w-]{11}$/);
/** Whose numbers these are. Built on the server from the verified connection, never from the browser. */
export interface Channel { kind: Kind; channelId: string }

/** Google data has to be read again or deleted within this many days of being fetched. */
export const MAX_AGE_DAYS = 30;
const DAY_MS = 86_400_000;

const checksum = z.string().regex(/^[a-f0-9]{64}$/);
/** M1 reads live and keeps nothing. From M2 on, a report comes from one numbered stored revision. */
export const reportRevisionSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("live") }),
  z.strictObject({ mode: z.literal("stored"), revision: z.int().positive(), checksum }),
]);
/** A stored set. Only a committed one can be the one on screen. */
export const storedRevisionSchema = z.strictObject({
  revision: z.int().positive(), checksum, source: sourceSchema,
  status: z.enum(["staged", "committed", "superseded", "failed"]), active: z.boolean(),
  retrievedAt: z.iso.datetime(), expiresAt: z.iso.datetime().nullable(),
}).superRefine((r, ctx) => {
  if (r.active && r.status !== "committed") ctx.addIssue({ code: "custom", path: ["active"], message: "only a committed revision can be active" });
  if (r.source === "studio") return;
  const age = r.expiresAt === null ? Infinity : Date.parse(r.expiresAt) - Date.parse(r.retrievedAt);
  if (age <= 0 || age > MAX_AGE_DAYS * DAY_MS) ctx.addIssue({ code: "custom", path: ["expiresAt"], message: "API data must expire within 30 days" });
});
export type StoredRevision = z.infer<typeof storedRevisionSchema>;

/** The days the source really answered for. `missingDays` lie inside it and are not zeros. */
export const coverageSchema = z.strictObject({ from: calendarDate, to: calendarDate, missingDays: z.array(calendarDate).max(400) })
  .superRefine((c, ctx) => {
    if (c.from > c.to) { ctx.addIssue({ code: "custom", message: "coverage ends before it starts" }); return; }
    if (new Set(c.missingDays).size !== c.missingDays.length || c.missingDays.some(d => d <= c.from || d >= c.to))
      ctx.addIssue({ code: "custom", path: ["missingDays"], message: "missing days must be unique and strictly inside the coverage" });
  });

const warningSchema = z.enum(["late_data", "unknown_timezone", "unknown_columns", "top_rows_only", "manual_channel_match", "views_method_changed"]);

const row = <T extends z.ZodRawShape>(dimensions: T) => z.strictObject({ ...dimensions, cells: z.array(cellSchema).min(1).max(20) });
const report = <P extends string, T extends z.ZodRawShape, X extends z.ZodRawShape>(profile: P, source: z.ZodType<Source>, dimensions: T, extra: X) => z.strictObject({
  profile: z.literal(profile), source,
  kind: kindSchema, channelId: channelIdSchema,
  requested: periodSchema, coverage: coverageSchema.nullable(),
  timezone: z.string().min(1).max(64).nullable(),
  retrievedAt: z.iso.datetime(), revision: reportRevisionSchema,
  /** `top`: the largest rows only. `subset`: rows someone picked in Studio. Neither is the whole channel. */
  rowScope: z.enum(["all", "top", "subset"]),
  columns: z.array(z.strictObject({ metric: metricSchema, unit: unitSchema })).min(1).max(20),
  rows: z.array(row(dimensions)).max(200_000),
  warnings: z.array(warningSchema).max(10),
  ...extra,
});

const analytics = z.literal("analytics"), reporting = z.literal("reporting"), studio = z.literal("studio");
const video = { videoId: videoIdSchema }, day = { date: calendarDate };
/** One shape per profile, so rows of different grain can't share a report. */
const shapes = z.discriminatedUnion("profile", [
  report("summary", analytics, {}, {}),
  report("day", analytics, day, {}),
  report("video", analytics, video, {}),
  /** An unknown code stays as Google sent it. */
  report("traffic", analytics, { trafficSource: z.string().min(1).max(100) }, {}),
  report("playlist", analytics, { playlistId: z.string().min(1).max(100) }, {}),
  report("retention", analytics, { elapsedRatio: z.number().min(0).max(1) }, video),
  report("reach", reporting, { ...day, ...video }, {}),
  report("studio_total", studio, {}, {}),
  report("studio_videos", studio, video, {}),
  report("studio_chart", studio, { ...day, ...video }, {}),
  report("studio_days", studio, day, {}),
]);
type Shape = z.infer<typeof shapes>;
export type Profile = Shape["profile"];
export type ReportOf<P extends Profile> = Extract<Shape, { profile: P }>;

/** What one row of a profile counts. Different grains are never added up or compared. */
export const GRAIN = {
  summary: "channel_period", day: "channel_day", video: "video_period", traffic: "traffic_period", playlist: "playlist_period",
  retention: "video_curve", reach: "video_day",
  studio_total: "channel_period", studio_videos: "video_period", studio_chart: "video_day", studio_days: "channel_day",
} as const satisfies Record<Profile, string>;
const RETENTION_METRICS: readonly Metric[] = ["audienceWatchRatio", "relativeRetention"];

export type Completeness = "complete" | "partial" | "none";
/** Worked out from the coverage every time, so it can't disagree with it. */
export function completenessOf(r: { requested: Period; coverage: z.infer<typeof coverageSchema> | null }): Completeness {
  if (!r.coverage) return "none";
  return samePeriod(r.coverage, r.requested) && r.coverage.missingDays.length === 0 ? "complete" : "partial";
}

const rowKey = (row: { cells: Cell[] }) => JSON.stringify(Object.entries(row).filter(([name]) => name !== "cells").sort());

export const reportSchema = shapes.superRefine((r, ctx) => {
  const issue = (message: string, ...path: (string | number)[]) => ctx.addIssue({ code: "custom", message, path });
  const completeness = completenessOf(r);
  const isPeriod = GRAIN[r.profile] !== "channel_day" && GRAIN[r.profile] !== "video_day";

  if (r.coverage && !contains(r.requested, r.coverage)) issue("coverage is wider than the request", "coverage");
  if (r.source === "studio") {
    if (r.timezone === null && !r.warnings.includes("unknown_timezone")) issue("an unknown time zone needs a warning", "timezone");
  } else if (r.timezone !== YOUTUBE_TIMEZONE) issue("API days are Pacific days", "timezone");
  if (r.rowScope !== "all" && !r.warnings.includes("top_rows_only")) issue("an incomplete list needs a warning", "rowScope");
  if (r.profile === "studio_chart" && r.rowScope !== "subset") issue("the Studio chart is always a subset", "rowScope");
  if (GRAIN[r.profile] === "channel_period" && r.rows.length > 1) issue("a channel total has one row", "rows");

  if (new Set(r.columns.map(c => c.metric)).size !== r.columns.length) issue("a metric appears twice", "columns");
  r.columns.forEach((c, i) => {
    const info = metricInfo(c.metric);
    if (c.unit !== info.unit) issue(`${c.metric} is measured in ${info.unit}`, "columns", i);
    if (!info.sources.includes(r.source)) issue(`${r.source} does not report ${c.metric}`, "columns", i);
    if ((r.profile === "retention") !== RETENTION_METRICS.includes(c.metric)) issue(`${c.metric} does not belong to ${r.profile}`, "columns", i);
  });

  const missing = new Set(r.coverage?.missingDays);
  const seen = new Set<string>(), dates = new Set<string>();
  r.rows.forEach((row, i) => {
    const key = rowKey(row);
    if (seen.has(key)) issue("two rows describe the same thing", "rows", i);
    seen.add(key);
    if (row.cells.length !== r.columns.length) { issue("every column needs a cell", "rows", i, "cells"); return; }
    const date = "date" in row && typeof row.date === "string" ? row.date : null;
    if (date) dates.add(date);
    const covered = r.coverage !== null && (date === null || (r.coverage.from <= date && date <= r.coverage.to && !missing.has(date)));
    row.cells.forEach((cell, c) => {
      if (cell.value === null) return;
      if (!covered) issue("a value lies outside the covered days", "rows", i, "cells", c);
      if (isPeriod && completeness === "partial" && (cell.quality === "available" || cell.quality === "zero"))
        issue("a total over part of the period must be marked partial", "rows", i, "cells", c);
      if (completeness === "complete" && isPeriod && cell.quality === "partial") issue("a full period can't be marked partial", "rows", i, "cells", c);
      const problem = valueProblem(r.columns[c]!.metric, cell.value);
      if (problem) issue(problem, "rows", i, "cells", c);
    });
  });
  // A day nobody mentions would look like a day without views.
  if (GRAIN[r.profile] === "channel_day" && r.coverage && r.coverage.from <= r.coverage.to && periodDays(r.coverage) <= 400
    && listDays(r.coverage).some(d => !dates.has(d) && !missing.has(d)))
    issue("a covered day has neither a row nor a missing mark", "rows");
});
export type Report = z.infer<typeof reportSchema>;

export type Checked<T> = { ok: true; value: T } | { ok: false; code: "wrong_channel" | "invalid_data" };
/** Accepts a report only for the channel that was asked for. The channel is checked before the numbers. */
export function checkReport(input: unknown, expected: Channel): Checked<Report> {
  const owner = z.object({ kind: kindSchema, channelId: channelIdSchema }).safeParse(input);
  if (!owner.success) return { ok: false, code: "invalid_data" };
  if (owner.data.kind !== expected.kind || owner.data.channelId !== expected.channelId) return { ok: false, code: "wrong_channel" };
  const parsed = reportSchema.safeParse(input);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, code: "invalid_data" };
}

export type NotComparable = "other_channel" | "other_source" | "other_profile" | "other_length" | "incomplete" | "too_old";
/** Whether two reports may stand side by side as "now" and "before". Null means yes. */
export function whyNotComparable(a: Report, b: Report, now: Date): NotComparable | null {
  if (a.kind !== b.kind || a.channelId !== b.channelId) return "other_channel";
  if (a.source !== b.source || a.timezone !== b.timezone) return "other_source";
  if (a.profile !== b.profile || (a.profile === "retention" && b.profile === "retention" && a.videoId !== b.videoId)) return "other_profile";
  if (periodDays(a.requested) !== periodDays(b.requested)) return "other_length";
  if (completenessOf(a) !== "complete" || completenessOf(b) !== "complete") return "incomplete";
  if ([a, b].some(r => now.getTime() - Date.parse(r.retrievedAt) > MAX_AGE_DAYS * DAY_MS)) return "too_old";
  return null;
}
/** A list of videos can be narrowed to one day only when its source has video days. */
export const canFilterByDay = (profile: Profile) => GRAIN[profile] === "video_day";
