import type { Cell, Overview, Report } from "@/lib/youtube-growth/contracts";
import { length, number } from "@/lib/youtube-growth/view";

export type Section = Overview["sections"]["days"];
type ShownMetric = "impressions" | "impressionsCtr" | "views" | "minutesWatched" | "averageViewDuration" | "subscribersGained";

export function cellOf(report: Report, row: { cells: Cell[] } | undefined, metric: ShownMetric): Cell | null {
  const at = report.columns.findIndex(c => c.metric === metric);
  return at < 0 ? null : row?.cells[at] ?? null;
}
const PERCENT = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });
/** Google's minutes are shown as hours, a length as minutes and seconds. No value is a dash, never a zero. */
export function show(metric: ShownMetric, value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (metric === "impressionsCtr") return `${PERCENT.format(value)} %`;
  return metric === "minutesWatched" ? number(value / 60) : metric === "averageViewDuration" ? length(value) : number(value);
}
export const METRIC_NAME: Record<ShownMetric, string> = {
  views: "Перегляди", minutesWatched: "Час перегляду, год", subscribersGained: "Нові підписники", averageViewDuration: "Середня тривалість перегляду", impressions: "Покази обкладинок", impressionsCtr: "CTR обкладинок",
};
