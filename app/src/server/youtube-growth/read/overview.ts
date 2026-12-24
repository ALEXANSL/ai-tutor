import "server-only";
import { randomUUID } from "node:crypto";
import { growthError, lastFinishedDay, metaOf, overviewSchema, previousPeriod, requestedPeriodSchema, type Kind, type Meta, type Overview, type Period, type Report } from "@/lib/youtube-growth/contracts";
import { readDays, readReach, readSummary, readTraffic, readVideos, sliceDays } from "../analytics/reports";
import { assertStillCurrent, openConnection } from "../auth/connection";
import { GrowthAuthError } from "../auth/google";
import { linksFor } from "../catalog/links";
import { readCards } from "./videos";

const PANEL_TIMEOUT_MS = 15_000;
type Section = Overview["sections"]["days"];
export interface OverviewAnswer { data: Overview; meta: Meta }

export function parsePeriod(params: URLSearchParams, now = new Date()): Period {
  const parsed = requestedPeriodSchema.safeParse({ from: params.get("from"), to: params.get("to") });
  if (!parsed.success || parsed.data.to > lastFinishedDay(now)) throw new GrowthAuthError("invalid_period");
  return parsed.data;
}

/** The same panel opened twice at once is read once. Nothing outlives the answer, so this is not a cache. */
const running = new Map<string, Promise<OverviewAnswer>>();
export function readOverview(familyId: string, kind: Kind, period: Period, fetchImpl: typeof fetch = fetch): Promise<OverviewAnswer> {
  const key = [familyId, kind, period.from, period.to].join("|");
  const existing = running.get(key);
  if (existing) return existing;
  const started = load(familyId, kind, period, fetchImpl).finally(() => running.delete(key));
  running.set(key, started);
  return started;
}

/** Six Analytics requests: the days of both periods in one, then two totals, the videos, the traffic and the thumbnails. */
async function load(familyId: string, kind: Kind, period: Period, fetchImpl: typeof fetch): Promise<OverviewAnswer> {
  const signal = AbortSignal.timeout(PANEL_TIMEOUT_MS), options = { fetchImpl, signal };
  const access = await openConnection(familyId, kind, fetchImpl);
  const before = previousPeriod(period);
  // The days say which dates Google has at all. Without them a total could pass for a full one, so nothing else is asked.
  const both = await readDays(access, { from: before.from, to: period.to }, options);
  const days = sliceDays(access, both, period), daysBefore = sliceDays(access, both, before);

  const now = { period, coverage: days.coverage };
  const read = async (work: Promise<Report>): Promise<Section> => {
    try { return { state: "ok", report: await work }; }
    catch (e) {
      const known = e instanceof GrowthAuthError ? e : new GrowthAuthError("source_unavailable");
      return { state: "failed", error: growthError(known.code, randomUUID(), known.retryAfterSeconds) };
    }
  };
  const thumbnails = async (): Promise<Section | null> => {
    const report = await readReach(access, now, options).catch((e: unknown) => read(Promise.reject(e)));
    // Only whether Google answered, never a number: this tells us the metric works without anyone's screenshot.
    if (!report || !("state" in report)) console.warn("youtube growth reach", { kind, given: report !== null });
    return !report || "state" in report ? report : { state: "ok", report };
  };
  const [summary, previous, videos, traffic, reach, links] = await Promise.all([
    read(readSummary(access, now, options)), read(readSummary(access, { period: before, coverage: daysBefore.coverage }, options)),
    read(readVideos(access, now, options)), read(readTraffic(access, now, options)), thumbnails(), linksFor(familyId, access.channel),
  ]);
  const ids = videos.state === "ok" && videos.report.profile === "video" ? videos.report.rows.map(r => r.videoId) : [];
  const cards = await readCards(access, ids, links?.formats, options);

  await assertStillCurrent(familyId, access);
  const data = overviewSchema.safeParse({ ...access.channel, period, sections: { summary, previous, days: { state: "ok", report: days }, videos, traffic, reach }, cards, links: links?.of(ids) ?? null });
  if (!data.success) throw new GrowthAuthError("invalid_data");
  return { data: data.data, meta: metaOf(days, randomUUID()) };
}
