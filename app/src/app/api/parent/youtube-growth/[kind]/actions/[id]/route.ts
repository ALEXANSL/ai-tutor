import type { NextRequest } from "next/server";
import { z } from "zod";
import { changeActionInput } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthManager, parseKind } from "@/server/youtube-growth/auth/http";
import { changeAction } from "@/server/youtube-growth/editorial/actions";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const actor = await growthManager(), { kind, id } = await params, input = changeActionInput.safeParse(await request.json().catch(() => null));
    if (!z.uuid().safeParse(id).success) throw new GrowthAuthError("not_found");
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await changeAction(actor, parseKind(kind), id, input.data) });
  } catch (e) { return growthFailure(e); }
}
