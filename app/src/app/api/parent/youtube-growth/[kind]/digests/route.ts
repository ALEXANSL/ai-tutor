import type { NextRequest } from "next/server";
import { createDigestInput } from "@/lib/youtube-growth/contracts";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { readReports, refreshDigest } from "@/server/youtube-growth/reports/digests";
import { sameOrigin } from "@/server/voice/http";

export const maxDuration = 60;
type Context = { params: Promise<{ kind: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const { familyId } = await growthParent();
    return growthJson({ data: await readReports(familyId, parseKind((await params).kind)) });
  } catch (e) { return growthFailure(e); }
}
/** Makes the report of a week or brings it up to date. Dad mode may do it too: nothing leaves the app. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId, userId } = await growthParent(), kind = parseKind((await params).kind), input = createDigestInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await refreshDigest(familyId, kind, input.data.from, userId) });
  } catch (e) { return growthFailure(e); }
}
