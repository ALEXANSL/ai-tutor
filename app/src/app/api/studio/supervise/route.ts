import { after, NextResponse } from "next/server";
import { createServiceClient } from "@/server/supabase/clients";
import { ensureJobHandlers } from "@/server/jobs/kick";
import { superviseStudio } from "@/server/studio/supervisor";
import { superviseNews } from "@/server/news/issue";
import { superviseDiscussions } from "@/server/brainstorm/away";
import { drainAudits } from "@/server/decks/audit";
import { superviseDev } from "@/server/jarvis/dev";

/**
 * D-210: the Майстерня supervisor, called every five minutes by Supabase pg_cron (Vercel Hobby allows
 * only daily crons). The token lives only in the database (app_private.studio_supervisor); the route
 * asks the database whether it matches, so no secret has to be copied anywhere.
 */
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const token = request.headers.get("x-supervisor-token") ?? "";
  if (!/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await createServiceClient().rpc("studio_supervisor_token_ok", { candidate: token });
  if (error || data !== true) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  ensureJobHandlers();
  const started = Date.now();
  const report = await superviseStudio();
  // D-237: the weekly AI news issue moves on in the same five-minute pass, after the answer
  // (pg_cron waits only 60 s; the steps use the rest of this invocation's 300 s).
  after(() => superviseNews(started, started + 285_000).then(n => { if (n) console.warn("news supervisor stepped", n); }, error => console.error(`news supervisor deferred: ${(error as Error).message}`)));
  // JARVIS: discussions with a closed page go on, up to the rounds the parent allowed.
  after(() => superviseDiscussions(started, started + 285_000).then(n => { if (n) console.warn("discussion rounds", n); }, error => console.error(`discussions deferred: ${(error as Error).message}`)));
  after(() => superviseDev().then(n => { if (n) console.warn("development steps", n); }, error => console.error(`development deferred: ${(error as Error).message}`)));
  // D-265: queued checks of ready lessons.
  after(() => drainAudits(started + 285_000).then(n => { if (n) console.warn("lesson check steps", n); }, error => console.error(`lesson checks deferred: ${(error as Error).message}`)));
  return NextResponse.json(report);
}
