"use server";

import { requireParentAccess } from "@/server/auth/guards";
import { listStudioCourses } from "@/server/studio/courses";
import { courseSummary } from "@/lib/mia-project";

export async function readMiaCourses(published: boolean) {
  const { familyId } = await requireParentAccess();
  return courseSummary(await listStudioCourses(familyId), published === true);
}
