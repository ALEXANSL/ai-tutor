import type { NextRequest } from "next/server";
import { startPromoInput } from "@/lib/youtube-growth/contracts";
import { kickJobs } from "@/server/jobs/kick";
import { sameOrigin } from "@/server/voice/http";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { readPromo, startPromo } from "@/server/youtube-growth/promo/team";

/** The team works after the answer is sent, one step at a time. */
export const maxDuration = 300;
type Context = { params: Promise<{ kind: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const { familyId } = await growthParent(), promo = await readPromo(familyId, parseKind((await params).kind));
    // A page that watches the run also keeps it going. A step someone already took is left alone.
    if (promo.latest?.state === "working") kickJobs();
    return growthJson({ data: promo });
  } catch (e) { return growthFailure(e); }
}
/** The only place a paid run starts from. The button that calls it names the price. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId, userId } = await growthParent(), kind = parseKind((await params).kind), input = startPromoInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    const promo = await startPromo({ familyId, userId }, kind, input.data.wishes);
    kickJobs();
    return growthJson({ data: promo });
  } catch (e) { return growthFailure(e); }
}
