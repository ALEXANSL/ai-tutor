import type { NextRequest } from "next/server";
import { importCommitInput } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthManager, parseKind } from "@/server/youtube-growth/auth/http";
import { commitImport } from "@/server/youtube-growth/imports/service";
import { importSession } from "@/server/youtube-growth/imports/session";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const actor = await growthManager(), kind = parseKind((await params).kind);
    const input = importCommitInput.safeParse(await request.json().catch(() => null)), session = importSession(request);
    if (!input.success) throw new GrowthAuthError("invalid_data");
    if (!session) throw new GrowthAuthError("not_found");
    return growthJson({ data: await commitImport(actor, kind, input.data.batchId, input.data.expected, session) });
  } catch (e) { return growthFailure(e); }
}
