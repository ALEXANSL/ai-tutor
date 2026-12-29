"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { readStudioProject } from "@/server/studio/store";
import { startEnglishVersion } from "@/server/studio/language-versions";
import { kickStudio } from "@/server/studio/wake";
import { archiveStudioCourse, deleteStudioCourse, manageCourseFormDraft, type ManageResult } from "@/server/studio/course-manage";
import { studioDeckId } from "@/server/decks/lesson-deck";
import { remakeDeckWithTeam, remarkWorkingDeck } from "./narrated-decks";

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

const manageSchema = z.object({ kind: z.enum(["course", "draft"]), id: z.uuid(), action: z.enum(["archive", "restore", "delete"]) });

/** D-227: archive, return from the archive or delete a course or an unlaunched course draft. */
export async function manageCourseAction(input: z.input<typeof manageSchema>): Promise<ManageResult> {
  const { familyId } = await requireParentAccess();
  const { kind, id, action } = manageSchema.parse(input);
  try {
    const result = kind === "draft" ? await manageCourseFormDraft(familyId, id, action)
      : action === "delete" ? await deleteStudioCourse(familyId, id) : await archiveStudioCourse(familyId, id, action === "archive");
    revalidatePath("/parent/course-studio");
    revalidatePath("/parent/studio");
    return result;
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Не вдалося виконати дію. Спробуй ще раз." };
  }
}

async function requireCourseModule(projectId: string, deckId: string) {
  const { familyId } = await requireParentAccess();
  z.uuid().parse(projectId);
  const project = await readStudioProject(familyId, projectId);
  if (!project?.plan || !project.plan.lessons.some((_, index) => studioDeckId(familyId, projectId, index) === deckId)) throw new Error("Модуль не знайдено в цьому курсі.");
}

/** D-264: a remark to a module the team is still working on. */
export async function remarkCourseModuleAction(projectId: string, deckId: string, form: FormData) {
  await requireCourseModule(projectId, deckId);
  await remarkWorkingDeck(deckId, form);
  revalidatePath(`/parent/studio/${projectId}`);
}

/** D-227: remake one module of a course with the parent's remarks, even a ready and voiced one. */
export async function remakeCourseModuleAction(projectId: string, deckId: string, form: FormData) {
  await requireCourseModule(projectId, deckId);
  await remakeDeckWithTeam(deckId, form);
  revalidatePath(`/parent/studio/${projectId}`);
}
