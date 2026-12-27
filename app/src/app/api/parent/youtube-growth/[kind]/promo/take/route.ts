import type { NextRequest } from "next/server";
import { takePromoInput } from "@/lib/youtube-growth/contracts";
import { sameOrigin } from "@/server/voice/http";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { takePromo } from "@/server/youtube-growth/promo/team";

export const maxDuration = 60;

/** Moves a proposal to «Теми» or «Рішення». Free, and nothing changes on YouTube. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId, userId } = await growthParent(), kind = parseKind((await params).kind), input = takePromoInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await takePromo({ familyId, userId }, kind, input.data) });
  } catch (e) { return growthFailure(e); }
}
