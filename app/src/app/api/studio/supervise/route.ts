import { NextResponse } from "next/server";
import { createServiceClient } from "@/server/supabase/clients";
import { ensureJobHandlers } from "@/server/jobs/kick";
import { superviseStudio } from "@/server/studio/supervisor";

/**
 * D-209: the Майстерня supervisor, called every five minutes by Supabase pg_cron (Vercel Hobby allows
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
  const report = await superviseStudio();
  return NextResponse.json(report);
}
