import type { NextRequest } from "next/server";
import { disconnectInput } from "@/lib/youtube-growth/contracts";
import { disconnect } from "@/server/youtube-growth/auth/connection";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthManager, parseKind } from "@/server/youtube-growth/auth/http";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId } = await growthManager();
    const kind = parseKind((await params).kind);
    const input = disconnectInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await disconnect(familyId, kind, input.data) });
  } catch (e) { return growthFailure(e); }
}
