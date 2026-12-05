import { NextResponse } from "next/server";
import { getServerSecret } from "@/server/env";
import { recoverDeckQueue } from "@/server/decks/sweep";
import { JOB } from "@/server/ingest/pipeline";
import { isCronAuthorized } from "@/server/jobs/cron-auth";
import { ensureJobHandlers } from "@/server/jobs/kick";
import { enqueueJob, runJobs } from "@/server/jobs/runner";
import { createServiceClient } from "@/server/supabase/clients";
import { keepAllChannelsTidy } from "@/server/youtube/agent";
import { planAllAutoPrep } from "@/server/studio/auto-prep";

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
    await recoverDeckQueue().catch(() => console.warn("Presentation queue sweep deferred"));
    const { data } = await createServiceClient().from("families").select("id").returns<{ id: string }[]>();
    for (const f of data ?? []) await enqueueJob(f.id, JOB.sync, {}, { dedupeKey: JOB.sync });
    // D-157: nightly automatic preparation of the next two weeks of school topics.
    await planAllAutoPrep().catch(e => console.error(`auto prep sweep failed: ${(e as Error).message}`));
    // D-150: the nightly YouTube channel keeper (no button for the parent to press).
    await keepAllChannelsTidy().catch(e => console.error(`youtube upkeep sweep failed: ${(e as Error).message}`));
  } else if (new URL(request.url).searchParams.get("youtube") === "1") {
    // Alex 2026-12-05: lessons made during the day reach the channel the same afternoon too.
    await keepAllChannelsTidy().catch(e => console.error(`youtube upkeep sweep failed: ${(e as Error).message}`));
  }
  const { processed } = await runJobs({ budgetMs: 270_000 });
  return NextResponse.json({ processed });
}

export const GET = tick;
export const POST = tick;
