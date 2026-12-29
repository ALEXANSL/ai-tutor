import type { NextRequest } from "next/server";
import { draftCourseInput } from "@/lib/youtube-growth/contracts";
import { sameOrigin } from "@/server/voice/http";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { draftCourse } from "@/server/youtube-growth/promo/course-draft";

export const maxDuration = 60;

/** Fills in the Studio's form with one compared course. Free: the parent starts the work there himself. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId, userId } = await growthParent();
    if (parseKind((await params).kind) !== "adult") throw new GrowthAuthError("not_found");
    const input = draftCourseInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    return growthJson({ data: await draftCourse({ familyId, userId }, input.data) });
  } catch (e) { return growthFailure(e); }
}
