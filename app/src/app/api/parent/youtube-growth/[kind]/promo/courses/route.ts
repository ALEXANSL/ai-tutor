import type { NextRequest } from "next/server";
import { startCoursesInput } from "@/lib/youtube-growth/contracts";
import { kickJobs } from "@/server/jobs/kick";
import { sameOrigin } from "@/server/voice/http";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { growthFailure, growthJson, growthParent, parseKind } from "@/server/youtube-growth/auth/http";
import { readCourses, startCourses } from "@/server/youtube-growth/promo/courses";

/** The team works after the answer is sent, one step at a time. */
export const maxDuration = 300;
type Context = { params: Promise<{ kind: string }> };
/** Courses belong to the adult channel only. */
const adultOnly = async ({ params }: Context) => { if (parseKind((await params).kind) !== "adult") throw new GrowthAuthError("not_found"); };

export async function GET(_request: NextRequest, context: Context) {
  try {
    const { familyId } = await growthParent(); await adultOnly(context);
    const courses = await readCourses(familyId);
    if (courses.latest?.state === "working") kickJobs();
    return growthJson({ data: courses });
  } catch (e) { return growthFailure(e); }
}
/** The only place a paid comparison starts from. The button that calls it names the price. */
export async function POST(request: NextRequest, context: Context) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const { familyId, userId } = await growthParent(); await adultOnly(context);
    const input = startCoursesInput.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new GrowthAuthError("invalid_data");
    const courses = await startCourses({ familyId, userId }, input.data.wishes);
    kickJobs();
    return growthJson({ data: courses });
  } catch (e) { return growthFailure(e); }
}
