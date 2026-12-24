import type { NextRequest } from "next/server";
import { videoIdSchema } from "@/lib/youtube-growth/contracts";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { readVideoCost } from "@/server/youtube-growth/reports/costs";

export const maxDuration = 60;

/** What one video cost. A week's costs are part of its report. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const { familyId } = await growthParent(), kind = parseKind((await params).kind), video = videoIdSchema.safeParse(request.nextUrl.searchParams.get("video"));
    if (!GROWTH_FLAGS.reports) throw new GrowthAuthError("feature_off");
    if (!video.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await readVideoCost(familyId, kind, video.data) });
  } catch (e) { return growthFailure(e); }
}
