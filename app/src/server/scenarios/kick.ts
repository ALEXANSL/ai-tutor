import "server-only";
import { after } from "next/server";
import { getServerSecret } from "@/server/env";
import { ensureJobHandlers } from "@/server/jobs/kick";
import { runJobs } from "@/server/jobs/runner";
import { scenarioWorkActive } from "@/lib/scenario-studio";
import { readSeries, SCENARIO_WORK } from "./service";

function tickUrl(): string | null {
  const configured = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.APP_BASE_URL || "";
  try { const url = new URL(configured); return url.protocol === "https:" && !url.username && !url.password ? `${url.origin}/api/jobs/tick` : null; } catch { return null; }
}

/**
 * Runs this series' queued work after the response, in the page's own 300-second budget (the tab may be closed).
 * If work is left when the budget ends, the background tick gets one fresh invocation to finish it.
 */
export function kickSeriesWork(familyId: string, id: string) {
  ensureJobHandlers();
  after(async () => {
    try {
      await runJobs({ budgetMs: 270_000, target: { familyId, type: SCENARIO_WORK, dedupeKey: `scenario:${id}` } });
      const series = await readSeries(familyId, id);
      const url = tickUrl(); const secret = getServerSecret("CRON_SECRET");
      if (!series || !scenarioWorkActive(series.work) || !url || !secret) return;
      const headers: Record<string, string> = { authorization: `Bearer ${secret}` };
      if (new URL(url).hostname.endsWith(".vercel.app") && process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
      await fetch(url, { method: "POST", headers, signal: AbortSignal.timeout(6000), redirect: "error" }).catch(() => undefined);
    } catch (e) { console.error(`scenario work deferred: ${(e as Error).message}`); }
  });
}
