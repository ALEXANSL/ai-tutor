"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { readStudioProject } from "@/server/studio/store";
import { startEnglishVersion } from "@/server/studio/language-versions";
import { kickStudio } from "@/server/studio/wake";

/** D-200: «🇬🇧 Зробити англійську версію» of a Ukrainian adult course (a separate English course). */
export async function makeEnglishVersionAction(form: FormData) {
  const { familyId } = await requireParentAccess();
  const id = z.string().uuid().parse(form.get("projectId"));
  const project = await readStudioProject(familyId, id);
  if (!project) throw new Error("Курс не знайдено. Онови сторінку.");
  const englishId = await startEnglishVersion(familyId, id, project);
  kickStudio(familyId, englishId);
  revalidatePath("/parent/course-studio");
  redirect("/parent/course-studio?for=adults");
}
