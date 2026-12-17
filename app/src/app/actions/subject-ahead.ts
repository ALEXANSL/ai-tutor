"use server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { forFamily } from "@/server/db/family-scope";
import { startStudio } from "@/server/studio/workflow";
import { kickStudio } from "@/server/studio/wake";
import { savePrepQueue, type PrepQueueItem } from "@/server/studio/prep-queue";
import { preparedWorks, subjectPlanTopics } from "@/server/studio/subject-ahead";
import { prepBudget, prepKey, recordPrepLaunch, kyivDate, type AutoPrepItem } from "@/server/studio/auto-prep";
import { STUDIO_MAX_BUDGET, studioRequestSchema } from "@/lib/studio";
import { aheadRequest, SUBJECT_AHEAD_MAX, worksByTopic } from "@/lib/subject-ahead";
import { withParentLink } from "@/lib/topic-links";
import { readTopicLinks, saveTopicLinks } from "@/server/studio/topic-links";

const schema = z.object({
  queueId: z.string().uuid(),
  subjectId: z.string().uuid(),
  topicIds: z.array(z.string().uuid()).min(1).max(SUBJECT_AHEAD_MAX),
  wish: z.string().max(2000),
  budgetUsd: z.number().min(0.5).max(STUDIO_MAX_BUDGET),
}).strict();

function uuidFrom(text: string) {
  const bytes = createHash("sha256").update(text).digest().subarray(0, 16); bytes[6] = (bytes[6]! & 15) | 80; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex"); return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type SubjectAheadResult = { topicId: string; label: string; status: "ok"; projectId: string } | { topicId: string; label: string; status: "error"; message: string };

/** D-194: prepare the chosen next textbook topics of one subject ahead of school. The parent's click
 * is the launch; each topic becomes its own Studio project (extended lesson + narrated presentation).
 * A topic already prepared or in progress is skipped, so no alternative duplicate is paid for. */
export async function queueSubjectAheadAction(raw: unknown): Promise<{ status: "ok"; results: SubjectAheadResult[] } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  let input: z.infer<typeof schema>;
  try { input = schema.parse(raw); } catch { return { status: "error", message: `Вибери від 1 до ${SUBJECT_AHEAD_MAX} тем, побажання до 2000 символів.` }; }
  const scope = forFamily(familyId);
  const [year, subjectRow] = await Promise.all([
    scope.select("academic_years", "grade").eq("status", "active").limit(1).maybeSingle<{ grade: number }>(),
    scope.select("subjects", "id,name:name_uk").eq("id", input.subjectId).maybeSingle<{ id: string; name: string }>(),
  ]);
  const subject = subjectRow.data;
  if (!subject) return { status: "error", message: "Предмет не знайдено. Онови сторінку." };
  const [topics, works, month] = await Promise.all([subjectPlanTopics(familyId, subject.id), preparedWorks(familyId, [subject]), prepBudget(familyId).catch(() => null)]);
  const prepared = worksByTopic(works.get(subject.id) ?? [], topics);
  let left = month ? month.left : Infinity;
  const results: SubjectAheadResult[] = [];
  const started: Omit<AutoPrepItem, "createdAt">[] = [];
  // Textbook order, whatever order the boxes were ticked in.
  const chosen = topics.map((topic, index) => ({ topic, index })).filter(({ topic }) => input.topicIds.includes(topic.id));
  for (const id of input.topicIds) if (!topics.some(topic => topic.id === id)) results.push({ topicId: id, label: "Тема", status: "error", message: "Цієї теми вже немає в плані підручника. Онови сторінку." });
  for (const { topic, index } of chosen) {
    const label = `${subject.name} — ${topic.title.slice(0, 80)}`;
    try {
      const work = prepared.get(topic.id);
      if (work && work.state !== "stuck") throw new Error(work.state === "done" ? "Уже є готовий урок цієї теми." : "Урок цієї теми вже готується.");
      if (month && left < month.estimateUsd) throw new Error(`Не вміщується в місячний ліміт $${month.limit}. Його можна змінити в «Налаштуваннях» розкладу тижня.`);
      const request = studioRequestSchema.parse(aheadRequest(topic, subject, { wish: input.wish, budgetUsd: input.budgetUsd, grade: year.data?.grade ?? 6, extend: !!topic.href,
        previous: topics[index - 1]?.title ?? null, following: topics[index + 1]?.title ?? null }));
      const projectId = await startStudio(familyId, request, uuidFrom(`subject-ahead:${familyId}:${input.queueId}:${topic.id}`));
      kickStudio(familyId, projectId);
      results.push({ topicId: topic.id, label, status: "ok", projectId });
      if (month) left -= month.estimateUsd;
      started.push({ key: prepKey(subject.id, topic.title, null), projectId, label, date: kyivDate() });
    } catch (error) {
      unstable_rethrow(error);
      results.push({ topicId: topic.id, label, status: "error", message: error instanceof Error && error.message.length < 300 && !/secret|token|supabase|postgres/i.test(error.message) ? error.message : "Не вдалося поставити в чергу." });
    }
  }
  const items: PrepQueueItem[] = results.map(result => ({ label: result.label, date: kyivDate(), projectId: result.status === "ok" ? result.projectId : null, error: result.status === "error" ? result.message : null }));
  try { await savePrepQueue(familyId, input.queueId, { version: 1, createdAt: new Date().toISOString(), budgetUsd: input.budgetUsd, items }); }
  catch (error) { console.error("ahead queue record failed", error instanceof Error ? error.message : error); }
  try { await recordPrepLaunch(familyId, started); }
  catch (error) { console.error("ahead ledger record failed", error instanceof Error ? error.message : error); }
  revalidatePath("/parent/studio");
  return { status: "ok", results };
}

const linkSchema = z.object({ subjectId: z.string().uuid(), topicId: z.string().uuid(), workId: z.string().uuid(), on: z.boolean() }).strict();

/** D-212 (Alex 2026-12-17): the parent ties a ready lesson to a textbook topic (or unties it), so the plan
 * stops offering an already covered topic and a duplicate lesson is never paid for. */
export async function linkTopicWorkAction(raw: unknown): Promise<{ status: "ok" } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  const parsed = linkSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", message: "Вибери тему й урок." };
  const input = parsed.data;
  try {
    const { data: subject } = await forFamily(familyId).select("subjects", "id,name:name_uk").eq("id", input.subjectId).maybeSingle<{ id: string; name: string }>();
    if (!subject) return { status: "error", message: "Предмет не знайдено. Онови сторінку." };
    const [topics, links] = await Promise.all([subjectPlanTopics(familyId, subject.id), readTopicLinks(familyId)]);
    if (!topics.some(topic => topic.id === input.topicId)) return { status: "error", message: "Цієї теми вже немає в плані. Онови сторінку." };
    const work = ((await preparedWorks(familyId, [subject], links)).get(subject.id) ?? []).find(item => item.id === input.workId);
    if (!work) return { status: "error", message: "Урок не знайдено. Онови сторінку." };
    // The topics the work counts for now (its own links or its title), as the plan shows them.
    const current = [...worksByTopic([work], topics).keys()];
    await saveTopicLinks(familyId, { [work.id]: withParentLink(current, input.topicId, input.on, new Date().toISOString()) });
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: "Не вдалося зберегти. Спробуй ще раз." };
  }
  revalidatePath("/parent/studio");
  return { status: "ok" };
}
