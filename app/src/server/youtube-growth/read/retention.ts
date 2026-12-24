import "server-only";
import { randomUUID } from "node:crypto";
import { growthError, metaOf, retentionSchema, videoIdSchema, type Kind, type Meta, type Period, type Retention } from "@/lib/youtube-growth/contracts";
import { readDays, readRetention } from "../analytics/reports";
import { assertStillCurrent, openConnection } from "../auth/connection";
import { GrowthAuthError } from "../auth/google";
import { readTimeline } from "../timeline/slides";
import { readCards } from "./videos";

const PANEL_TIMEOUT_MS = 15_000;

/** One video: the days say what the period covers, then its curve. The slides come from our own file and never change the curve. */
export async function readVideoRetention(familyId: string, kind: Kind, videoId: string, period: Period, fetchImpl: typeof fetch = fetch): Promise<{ data: Retention; meta: Meta }> {
  if (!videoIdSchema.safeParse(videoId).success) throw new GrowthAuthError("not_found");
  const signal = AbortSignal.timeout(PANEL_TIMEOUT_MS), options = { fetchImpl, signal };
  const access = await openConnection(familyId, kind, fetchImpl);
  const [days, cards] = await Promise.all([readDays(access, period, options), readCards(access, [videoId], undefined, options)]);
  const durationSeconds = cards[0]?.durationSeconds ?? null;
  const [curve, timeline] = await Promise.all([
    readRetention(access, { period, coverage: days.coverage }, videoId, options).then(
      report => ({ state: "ok" as const, report }),
      e => {
        const known = e instanceof GrowthAuthError ? e : new GrowthAuthError("source_unavailable");
        return { state: "failed" as const, error: growthError(known.code, randomUUID(), known.retryAfterSeconds) };
      }),
    readTimeline(familyId, kind, videoId, durationSeconds, fetchImpl),
  ]);
  await assertStillCurrent(familyId, access);
  const data = retentionSchema.safeParse({ ...access.channel, videoId, period, durationSeconds, curve, timeline });
  if (!data.success) throw new GrowthAuthError("invalid_data");
  return { data: data.data, meta: metaOf(days, randomUUID()) };
}
