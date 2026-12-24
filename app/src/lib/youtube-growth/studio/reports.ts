import { checkReport, contains, lastFinishedDay, metricInfo, samePeriod, type Channel, type Metric, type Period, type Report } from "../contracts";
import { measuredDays, missingBetween, type StudioExport } from "./parse";

/** Studio puts at most this many videos into one export. */
export const STUDIO_TABLE_LIMIT = 500;
type Coverage = NonNullable<Report["coverage"]>;

/**
 * The four levels of an export as four separate reports: they are never added to one another. Null when
 * the files hold days outside the period or the period has no finished day.
 */
export function studioReports(e: StudioExport, channel: Channel, period: Period, now: Date, manualMatch: boolean): Report[] | null {
  const last = lastFinishedDay(now), measured = measuredDays(e);
  if (measured && !contains(period, measured)) return null;
  const days = new Set(e.days?.rows.map(r => r.date));
  // Only the file with the channel's days can say which days are there. The chart shows picked videos.
  const own: Period | null = days.size ? { from: e.days!.rows[0]!.date, to: e.days!.rows.at(-1)!.date } : period.from <= last ? { from: period.from, to: period.to < last ? period.to : last } : null;
  if (!own) return null;
  const coverage: Coverage = { ...own, missingDays: days.size ? missingBetween(own, days) : [] };
  const partial = !samePeriod(coverage, period) || coverage.missingDays.length > 0;
  const unknown = e.files.some(f => f.unknownColumns.length);
  const warnings = ["unknown_timezone", ...(partial ? ["late_data"] : []), ...(unknown ? ["unknown_columns"] : []), ...(manualMatch ? ["manual_channel_match"] : [])];
  const base = { source: "studio", ...channel, requested: period, timezone: null, retrievedAt: now.toISOString(), revision: { mode: "live" } };
  const columns = (metrics: Metric[]) => metrics.map(metric => ({ metric, unit: metricInfo(metric).unit }));
  // A total over a part of the period says so in every cell.
  const whole = <T extends { cells: Report["rows"][number]["cells"] }>(row: T): T => partial ? { ...row, cells: row.cells.map(c => (c.value === null ? c : { quality: "partial", value: c.value })) } : row;

  const reports: unknown[] = [];
  if (e.total) reports.push({ ...base, profile: "studio_total", coverage, rowScope: "all", warnings, columns: columns(e.total.metrics), rows: [whole({ cells: e.total.cells })] });
  if (e.videos) {
    const cut = e.videos.rows.length >= STUDIO_TABLE_LIMIT;
    reports.push({ ...base, profile: "studio_videos", coverage, rowScope: cut ? "top" : "all", warnings: cut ? [...warnings, "top_rows_only"] : warnings, columns: columns(e.videos.metrics), rows: e.videos.rows.map(whole) });
  }
  if (e.chart) {
    const dates = e.chart.rows.map(r => r.date).sort(), present = new Set(dates);
    const from = dates[0]! < coverage.from ? dates[0]! : coverage.from, to = dates.at(-1)! > coverage.to ? dates.at(-1)! : coverage.to;
    const missingDays = days.size ? missingBetween({ from, to }, new Set([...days, ...present])) : [];
    reports.push({ ...base, profile: "studio_chart", coverage: { from, to, missingDays }, rowScope: "subset", warnings: [...warnings, "top_rows_only"], columns: columns(e.chart.metrics), rows: e.chart.rows });
  }
  if (e.days) reports.push({ ...base, profile: "studio_days", coverage, rowScope: "all", warnings, columns: columns(e.days.metrics), rows: e.days.rows });

  const checked = reports.map(r => checkReport(r, channel));
  return checked.every(c => c.ok) ? checked.map(c => c.value) : null;
}
