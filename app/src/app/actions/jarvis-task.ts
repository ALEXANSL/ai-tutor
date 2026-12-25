"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TASK_KINDS, seriesRequest, studioValues, taskSchema, type Task, type TaskKind } from "@/lib/jarvis-task";
import { requireParentAccess } from "@/server/auth/guards";
import { listSubjects } from "@/server/books/queries";
import { forFamily } from "@/server/db/family-scope";
import { kickSeriesWork } from "@/server/scenarios/kick";
import { createSeries, queueSeriesWork, readSeries } from "@/server/scenarios/service";
import { launchStudioFormDraft, readStudioFormDraft, saveStudioFormDraft } from "@/server/studio/drafts";
import { kickStudio } from "@/server/studio/wake";

export interface MadeTask { id: string; kind: TaskKind; title: string; count: number; href: string }
export type TaskResult<T> = ({ status: "ok" } & T) | { status: "error"; message: string };
const failed = (e: unknown, fallback: string) => ({ status: "error" as const, message: e instanceof z.ZodError ? e.issues[0]?.message ?? fallback : e instanceof Error && /\p{Script=Cyrillic}/u.test(e.message) ? e.message : fallback });

/** Creates a real draft in the right studio. Free: nothing is prepared until the parent starts it. */
export async function createTaskAction(raw: Task): Promise<TaskResult<{ task: MadeTask }>> {
  const { familyId } = await requireParentAccess();
  try {
    const t = taskSchema.parse(raw);
    if (t.kind === "series") {
      await createSeries(familyId, seriesRequest(t), t.id);
      revalidatePath("/parent/scenario-studio");
      return { status: "ok", task: { id: t.id, kind: t.kind, title: t.title, count: t.count, href: `/parent/scenario-studio/${t.id}` } };
    }
    const [subjects, year] = await Promise.all([
      t.subjectId ? listSubjects(familyId) : [],
      forFamily(familyId).select("academic_years", "grade").eq("status", "active").limit(1).maybeSingle<{ grade: number }>(),
    ]);
    const subject = subjects.find(s => s.id === t.subjectId);
    if (t.subjectId && !subject) return { status: "error", message: "Такого предмета вже немає. Вибери інший." };
    await saveStudioFormDraft(familyId, t.id, null, studioValues(t, year.data?.grade ?? 6, subject?.name ?? null));
    revalidatePath("/parent/studio");
    return { status: "ok", task: { id: t.id, kind: t.kind, title: t.title, count: t.count, href: `/parent/studio/new?draft=${t.id}&from=%2Fparent` } };
  } catch (e) { return failed(e, "Не вдалося створити завдання. Спробуй ще раз."); }
}

/** The parent's own tap on a button with the price. Repeating it does not start or pay twice. */
export async function startTaskAction(kind: TaskKind, id: string): Promise<TaskResult<{ href: string }>> {
  const { familyId } = await requireParentAccess();
  try {
    z.enum(TASK_KINDS).parse(kind); z.uuid().parse(id);
    if (kind === "series") {
      const series = await readSeries(familyId, id);
      if (!series) return { status: "error", message: "Цієї серії вже немає." };
      if (!series.brief && !series.work?.analyze) { await queueSeriesWork(familyId, id, { analyze: true }); kickSeriesWork(familyId, id); }
      return { status: "ok", href: `/parent/scenario-studio/${id}` };
    }
    const draft = await readStudioFormDraft(familyId, id);
    if (!draft) return { status: "error", message: "Цієї чернетки вже немає." };
    const project = draft.projectId ?? await launchStudioFormDraft(familyId, id, draft.revision);
    if (!draft.projectId) kickStudio(familyId, project);
    revalidatePath("/parent/studio"); revalidatePath("/parent");
    return { status: "ok", href: `/parent/studio/${project}?from=%2Fparent` };
  } catch (e) { return failed(e, "Не вдалося запустити. Завдання збережено, відкрий його в майстерні."); }
}
