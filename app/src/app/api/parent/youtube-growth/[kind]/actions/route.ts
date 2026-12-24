import type { NextRequest } from "next/server";
import { createActionInput } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthManager, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { createAction, listActions } from "@/server/youtube-growth/editorial/actions";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ kind: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const { familyId } = await growthParent();
    return growthJson({ data: await listActions(familyId, parseKind((await params).kind)) });
  } catch (e) { return growthFailure(e); }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const actor = await growthManager(), kind = parseKind((await params).kind), input = createActionInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await createAction(actor, kind, input.data) });
  } catch (e) { return growthFailure(e); }
}
