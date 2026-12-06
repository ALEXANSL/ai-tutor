"use server";
import { z } from "zod";
import { requireParentAccess } from "@/server/auth/guards";
import { voiceActor } from "@/server/voice/service";
import { listSchoolEntries } from "@/server/eschool/store";
import { schoolWeek } from "@/lib/school-week";
import { weekPrepDays } from "@/server/studio/week-prep";
import { queueSchoolWeekAction } from "./school-week";
import type { WeekPrepRow } from "@/components/parent/studio/WeekPrep";

/** Budget of one lesson prepared from a diary card: the same default as «Підготовка на тиждень». */
const CARD_LESSON_BUDGET_USD = 3;

/** The «Підготовка на тиждень» row of one diary lesson: topic, homework due, the lesson of this
 * topic already in the base and the subject's textbook. Computed by the same code as the week tab. */
async function cardRow(familyId: string, lessonId: string): Promise<WeekPrepRow | null> {
  const { child } = await voiceActor(familyId);
  const records = await listSchoolEntries(familyId, child.id);
  const lesson = records.entries.find(view => view.id === lessonId && view.entry.source.kind === "lesson");
  if (!lesson) return null;
  const days = await weekPrepDays(familyId, records.entries, schoolWeek(records.entries, lesson.entry.source.lessonDate));
  return days.flatMap(day => day.rows).find(row => row.lessonId === lessonId) ?? null;
}

export type CardPrepInfo = { status: "ok"; book: string | null; existing: { title: string; href: string | null } | null; homework: number } | { status: "error"; message: string };

/** What the «Підготувати урок» form of a diary card shows before anything is spent. */
export async function cardPrepInfoAction(lessonId: string): Promise<CardPrepInfo> {
  const { familyId } = await requireParentAccess();
  if (!z.string().uuid().safeParse(lessonId).success) return { status: "error", message: "Урок не знайдено." };
  const row = await cardRow(familyId, lessonId).catch(() => null);
  if (!row) return { status: "error", message: "Урок зі щоденника не знайдено. Онови сторінку." };
  return { status: "ok", book: row.book, existing: row.existing ? { title: row.existing.title, href: row.existing.href ?? null } : null, homework: row.homework.length };
}

const prepSchema = z.object({ lessonId: z.string().uuid(), wish: z.string().max(2000), extended: z.boolean(), requestId: z.string().uuid() }).strict();

/** One click on a diary card: a full lesson (narrated presentation) for the diary topic with the
 * homework due for it, on the subject's textbook. «Розширений» builds on the lesson of this topic
 * already in the base; without one it asks for a longer, deeper lesson. Runs through the same
 * queue as «Підготовка на тиждень», so the lesson shows up there too. */
export async function prepareCardLessonAction(raw: unknown): Promise<{ status: "ok"; href: string } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  const parsed = prepSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", message: "Побажання — до 2000 символів." };
  const { lessonId, wish, extended, requestId } = parsed.data;
  const row = await cardRow(familyId, lessonId).catch(() => null);
  if (!row) return { status: "error", message: "Урок зі щоденника не знайдено. Онови сторінку." };
  const deeper = extended && !row.existing ? "Зроби розширений урок: глибше пояснення, більше розібраних прикладів і практики, ніж у звичайному уроці." : "";
  const result = await queueSchoolWeekAction({
    queueId: requestId, budgetUsd: CARD_LESSON_BUDGET_USD, commonWish: "",
    items: [{ lessonId, homeworkIds: row.homework.map(item => item.id), wish: [wish.trim(), deeper].filter(Boolean).join("\n"), narratedDeck: false, output: "presentation",
      base: row.existing ? { topicId: row.existing.topicId, extend: extended, predicted: row.existing.how === "predicted" } : null }],
  });
  if (result.status === "error") return result;
  const first = result.results[0];
  if (!first || first.status === "error") return { status: "error", message: first?.message ?? "Не вдалося поставити в чергу." };
  return { status: "ok", href: `/parent/studio/${first.projectId}` };
}
