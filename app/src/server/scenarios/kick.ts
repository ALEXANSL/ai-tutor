import "server-only";
import { after } from "next/server";
import { getServerSecret } from "@/server/env";
import { ensureJobHandlers } from "@/server/jobs/kick";
import { runJobs } from "@/server/jobs/runner";
import { createServiceClient } from "@/server/supabase/clients";
import { SCENARIO_WORK } from "./service";

/** Each invocation writes about one review round of a batch; the review loop (≤ 3 rewrites, D-184) chains more ticks (bounded). */
const MAX_HOPS = 40;

function tickUrl(): string | null {
  const configured = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.APP_BASE_URL || "";
  try { const url = new URL(configured); return url.protocol === "https:" && !url.username && !url.password ? `${url.origin}/api/jobs/tick` : null; } catch { return null; }
}

/** If scenario work is still queued, hands it to a fresh /api/jobs/tick invocation (its own 300-second budget). */
export async function continueScenarioWork(hop: number) {
  if (hop >= MAX_HOPS) return;
  const { data } = await createServiceClient().from("jobs").select("run_after").eq("type", SCENARIO_WORK).eq("status", "queued").order("run_after").limit(1).returns<{ run_after: string }[]>();
  const url = tickUrl(); const secret = getServerSecret("CRON_SECRET");
  if (!data?.length || !url || !secret) return;
  // The job is requeued a little later (so one invocation never spins on it); wait for it, within the remaining budget.
  const wait = Date.parse(data[0]!.run_after) - Date.now() + 500;
  if (wait > 25_000) return;
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  const headers: Record<string, string> = { authorization: `Bearer ${secret}`, "x-scenario-hop": String(hop + 1) };
  if (new URL(url).hostname.endsWith(".vercel.app") && process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  await fetch(url, { method: "POST", headers, signal: AbortSignal.timeout(6000), redirect: "error" }).catch(() => undefined);
}

/** Runs this series' queued work after the response, in the page's own 300-second budget (the tab may be closed). */
export function kickSeriesWork(familyId: string, id: string) {
  ensureJobHandlers();
  after(async () => {
    try {
      await runJobs({ budgetMs: 270_000, target: { familyId, type: SCENARIO_WORK, dedupeKey: `scenario:${id}` } });
      await continueScenarioWork(0);
    } catch (e) { console.error(`scenario work deferred: ${(e as Error).message}`); }
  });
}
