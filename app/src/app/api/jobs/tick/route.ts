import { NextResponse } from "next/server";
import { getServerSecret } from "@/server/env";
import { recoverDeckQueue } from "@/server/decks/sweep";
import { JOB } from "@/server/ingest/pipeline";
import { isCronAuthorized } from "@/server/jobs/cron-auth";
import { ensureJobHandlers } from "@/server/jobs/kick";
import { enqueueJob, runJobs } from "@/server/jobs/runner";
import { createServiceClient } from "@/server/supabase/clients";
import { keepAllChannelsTidy } from "@/server/youtube/agent";
import { nightlyReports } from "@/server/youtube-growth/reports/digests";
import { purgeGrowth } from "@/server/youtube-growth/store/batches";
import { continueScenarioWork } from "@/server/scenarios/kick";

/**
 * Background tick (ADR-015). Called by Vercel Cron (daily "check the folder",
 * `?sync=1`) and optionally by Supabase pg_cron every minute. Protected by
 * CRON_SECRET (`Authorization: Bearer …`, sent by Vercel Cron automatically).
 */
export const maxDuration = 300;
export const dynamic = "force-dynamic";

async function tick(request: Request) {
  const secret = getServerSecret("CRON_SECRET");
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 503 });
  if (!isCronAuthorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  ensureJobHandlers();
  if (new URL(request.url).searchParams.get("sync") === "1") {
    // YTGC T17: what must not be kept goes first and with every switch of the center off. A failure here stops nothing below.
    const cleanup = await purgeGrowth(createServiceClient()).then(() => "ok" as const, e => { console.error("youtube growth purge", { errorType: (e as Error).name }); return "failed" as const; });
    await recoverDeckQueue().catch(() => console.warn("Presentation queue sweep deferred"));
    const { data } = await createServiceClient().from("families").select("id").returns<{ id: string }[]>();
    for (const f of data ?? []) await enqueueJob(f.id, JOB.sync, {}, { dedupeKey: JOB.sync });
    // D-150: the nightly YouTube channel keeper (no button for the parent to press).
    await keepAllChannelsTidy().catch(e => console.error(`youtube upkeep sweep failed: ${(e as Error).message}`));
    // YTGC T22: last, so that a slow report never holds up publishing.
    await nightlyReports((data ?? []).map(f => f.id), cleanup).catch(() => undefined);
  } else if (new URL(request.url).searchParams.get("youtube") === "1") {
    // Alex 2026-12-05: lessons made during the day reach the channel the same afternoon too.
    await keepAllChannelsTidy().catch(e => console.error(`youtube upkeep sweep failed: ${(e as Error).message}`));
  }
  const { processed } = await runJobs({ budgetMs: 270_000 });
  // D-169: a long series of scripts continues in the next invocation (bounded hops).
  const hop = Number(request.headers.get("x-scenario-hop") ?? 0);
  await continueScenarioWork(Number.isFinite(hop) ? hop : 0).catch(() => undefined);
  return NextResponse.json({ processed });
}

export const GET = tick;
export const POST = tick;
