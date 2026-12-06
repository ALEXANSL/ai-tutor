"use server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { voiceActor } from "@/server/voice/service";
import { readSchoolDoc, SCHOOL_ENTRY } from "@/server/eschool/store";
import { forFamily } from "@/server/db/family-scope";
import { startStudio } from "@/server/studio/workflow";
import { kickStudio } from "@/server/studio/wake";
import { savePrepQueue, type PrepQueueItem } from "@/server/studio/prep-queue";
import { STUDIO_MAX_BUDGET, studioRequestSchema } from "@/lib/studio";
import { SCHOOL_WEEK_QUEUE_MAX, schoolPrepRequest } from "@/lib/school-week";
import { entrySubjectId, subjectBaseTopics } from "@/server/studio/week-prep";
import type { SchoolEntry } from "@/lib/eschool";
import { prepBudget, prepKey, recordPrepLaunch, type AutoPrepItem } from "@/server/studio/auto-prep";

const queueSchema = z.object({
  queueId: z.string().uuid(),
  budgetUsd: z.number().min(0.5).max(STUDIO_MAX_BUDGET),
  commonWish: z.string().max(2000),
  items: z.array(z.object({
    lessonId: z.string().uuid().nullable(),
    homeworkIds: z.array(z.string().uuid()).max(6),
    wish: z.string().max(2000),
    narratedDeck: z.boolean(),
    output: z.enum(["presentation", "practice"]).optional(),
    base: z.object({ topicId: z.string().uuid(), extend: z.boolean(), predicted: z.boolean() }).strict().nullable().optional(),
  }).strict().refine(item => item.lessonId || item.homeworkIds.length, "empty")).min(1).max(SCHOOL_WEEK_QUEUE_MAX),
}).strict();

function uuidFrom(text: string) {
  const bytes = createHash("sha256").update(text).digest().subarray(0, 16); bytes[6] = (bytes[6]! & 15) | 80; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex"); return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type SchoolWeekResult = { index: number; label: string; status: "ok"; projectId: string } | { index: number; label: string; status: "error"; message: string };

/** D-144: launch a preparation queue for picked diary lessons (with the homework
 * due for them and the parent's wish per lesson). The parent's click is the
 * launch; each item becomes an autonomous Studio project limited by `budgetUsd`
 * and one failed item never stops the others. The queue id makes a repeated
 * click idempotent. */
export async function queueSchoolWeekAction(raw: unknown): Promise<{ status: "ok"; results: SchoolWeekResult[] } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  let input: z.infer<typeof queueSchema>;
  try { input = queueSchema.parse(raw); } catch { return { status: "error", message: `Перевір чергу: від 1 до ${SCHOOL_WEEK_QUEUE_MAX} уроків, ліміт на урок від $0.5, побажання до 2000 символів.` }; }
  const { child } = await voiceActor(familyId);
  const scope = forFamily(familyId);
  const [year, subjectRows] = await Promise.all([
    scope.select("academic_years", "grade").eq("status", "active").limit(1).maybeSingle<{ grade: number }>(),
    scope.select("subjects", "id,name:name_uk").eq("kind", "school_subject").eq("active", true).returns<{ id: string; name: string }[]>(),
  ]);
  const baseTopics = new Map<string, Awaited<ReturnType<typeof subjectBaseTopics>>>();
  const grade = year.data?.grade ?? 6;
  const subjects = subjectRows.data ?? [];
  const read = (id: string) => readSchoolDoc<SchoolEntry>(familyId, child.id, id, SCHOOL_ENTRY);
  const results: SchoolWeekResult[] = [];
  const dates: string[] = [];
  // D-157a: the parent's monthly limit; items past it are not started (nearest first, as the parent listed them).
  const month = await prepBudget(familyId).catch(() => null);
  let left = month ? month.left : Infinity;
  const started: Omit<AutoPrepItem, "createdAt">[] = [];
  for (const [index, item] of input.items.entries()) {
    let label = "Урок";
    try {
      const lesson = item.lessonId ? await read(item.lessonId) : null;
      if (item.lessonId && (!lesson || lesson.source.kind !== "lesson")) throw new Error("Урок зі щоденника не знайдено. Онови сторінку.");
      const homework = (await Promise.all(item.homeworkIds.map(read))).filter((entry): entry is SchoolEntry => !!entry && entry.source.kind === "homework");
      const main = lesson ?? homework[0];
      if (!main) throw new Error("Домашнє завдання не знайдено. Онови сторінку.");
      dates[index] = main.source.kind === "lesson" ? main.source.lessonDate : main.source.dueDate ?? main.source.lessonDate;
      label = `${main.source.subject}${main.source.topic.trim() ? ` — ${main.source.topic.trim().slice(0, 80)}` : ""}`;
      // The textbook is the base: an unlinked diary subject is matched to the family's subject by name.
      const subjectId = entrySubjectId(main, subjects);
      if (month && left < month.estimateUsd) throw new Error(`Не вміщується в місячний ліміт $${month.limit}. Його можна змінити в «Ліміт і предмети».`);
      // The chosen existing lesson must be a ready lesson of this subject.
      let base = null;
      if (item.base && lesson && subjectId) {
        if (!baseTopics.has(subjectId)) baseTopics.set(subjectId, await subjectBaseTopics(familyId, subjectId));
        const topic = baseTopics.get(subjectId)!.find(candidate => candidate.id === item.base!.topicId);
        if (!topic) throw new Error("Наявний урок цієї теми недоступний. Онови сторінку.");
        base = { topicId: topic.id, title: topic.title, extend: item.base.extend, predicted: item.base.predicted };
      }
      const wish = [item.wish.trim(), input.commonWish.trim()].filter(Boolean).join("\n");
      const request = studioRequestSchema.parse({ ...schoolPrepRequest(lesson, homework, { wish, narratedDeck: item.narratedDeck, budgetUsd: input.budgetUsd, grade, subjectId, base }), ...(item.output ? { output: item.output } : {}) });
      const projectId = await startStudio(familyId, request, uuidFrom(`school-week:${familyId}:${input.queueId}:${index}:${item.lessonId ?? item.homeworkIds.join(",")}`));
      kickStudio(familyId, projectId);
      results.push({ index, label, status: "ok", projectId });
      if (month) left -= month.estimateUsd;
      started.push({ key: prepKey(subjectId, lesson?.source.topic ?? "", item.lessonId ?? item.homeworkIds.join(",")), projectId, label, date: dates[index] ?? "" });
    } catch (error) {
      unstable_rethrow(error);
      results.push({ index, label, status: "error", message: error instanceof Error && error.message.length < 300 && !/secret|token|supabase|postgres/i.test(error.message) ? error.message : "Не вдалося поставити в чергу." });
    }
  }
  const items: PrepQueueItem[] = results.map(result => ({ label: result.label, date: dates[result.index] ?? "", projectId: result.status === "ok" ? result.projectId : null, error: result.status === "error" ? result.message : null }));
  try { await savePrepQueue(familyId, input.queueId, { version: 1, createdAt: new Date().toISOString(), budgetUsd: input.budgetUsd, items }); }
  catch (error) { console.error("prep queue record failed", error instanceof Error ? error.message : error); }
  try { await recordPrepLaunch(familyId, started); }
  catch (error) { console.error("prep ledger record failed", error instanceof Error ? error.message : error); }
  revalidatePath("/parent/studio");
  return { status: "ok", results };
}
