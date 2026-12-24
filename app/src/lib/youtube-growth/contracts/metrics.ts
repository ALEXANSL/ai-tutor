import { z } from "zod";

export const sourceSchema = z.enum(["analytics", "reporting", "studio"]);
export type Source = z.infer<typeof sourceSchema>;

export const unitSchema = z.enum(["count", "minutes", "hours", "seconds", "percent", "ratio"]);
export type Unit = z.infer<typeof unitSchema>;

/**
 * Each metric keeps the name and unit of its source. Studio hours are not API minutes, and Studio
 * "Subscribers" is neither gained nor lost, so they are separate metrics and can't be swapped.
 * `percent` is percentage points: 0.7 means 0.7 %.
 */
const METRICS = {
  views: { unit: "count", sources: ["analytics", "studio"] },
  engagedViews: { unit: "count", sources: ["analytics"] },
  minutesWatched: { unit: "minutes", sources: ["analytics"] },
  hoursWatched: { unit: "hours", sources: ["studio"] },
  averageViewDuration: { unit: "seconds", sources: ["analytics", "studio"] },
  averageViewPercentage: { unit: "percent", sources: ["analytics", "studio"] },
  subscribersGained: { unit: "count", sources: ["analytics"] },
  subscribersLost: { unit: "count", sources: ["analytics"] },
  subscribersStudio: { unit: "count", sources: ["studio"], signed: true },
  impressions: { unit: "count", sources: ["analytics", "reporting", "studio"] },
  impressionsCtr: { unit: "percent", sources: ["analytics", "reporting", "studio"], max: 100 },
  /** Rewatching can lift this above 1. Never clip it. */
  audienceWatchRatio: { unit: "ratio", sources: ["analytics"] },
  relativeRetention: { unit: "ratio", sources: ["analytics"], max: 1 },
} as const satisfies Record<string, { unit: Unit; sources: readonly Source[]; signed?: true; max?: number }>;

export type Metric = keyof typeof METRICS;
export const metricSchema = z.enum(Object.keys(METRICS) as [Metric, ...Metric[]]);
export const metricInfo = (metric: Metric): { unit: Unit; sources: readonly Source[]; signed?: true; max?: number } => METRICS[metric];

/** Why a number can't belong to this metric, or null when it can. */
export function valueProblem(metric: Metric, value: number): string | null {
  const { unit, signed, max } = metricInfo(metric);
  if (unit === "count" && !Number.isInteger(value)) return `${metric} must be a whole number`;
  if (!signed && value < 0) return `${metric} can't be negative`;
  if (max !== undefined && value > max) return `${metric} can't exceed ${max}`;
  return null;
}
