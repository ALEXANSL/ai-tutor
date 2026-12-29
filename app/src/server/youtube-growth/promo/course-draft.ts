import "server-only";
import { studioValues } from "@/lib/jarvis-task";
import type { CourseIdea } from "@/lib/youtube-growth/contracts";
import { documentId } from "@/server/audiobooks/store";
import { readStudioFormDraft, saveStudioFormDraft } from "@/server/studio/drafts";
import type { Actor } from "../auth/flow";
import { GrowthAuthError } from "../auth/google";
import { COURSE_CHOICE, readCourseRuns } from "./courses";
import { markTaken } from "./steps";

/** The wish the Studio's form opens with. The parent reads and changes it before anything is made. */
export const ideaText = (c: CourseIdea) => [
  `Одна навичка: ${c.skill}`, `Для кого: ${c.audience}`, `Готовий результат у кінці: ${c.outcome}`, `Наскрізний вигаданий приклад: ${c.example}`, `Інструмент: ${c.tool}. Глядач проходить курс безкоштовно.`,
  `Модулі:\n${c.modules.map((m, i) => `${i + 1}. ${m}`).join("\n")}`, `Чого не дають наші наявні курси: ${c.gap}`, `Врахувати ризик: ${c.risk}`,
  "Кожен модуль: готовий результат на першій хвилині, показ на справжніх екранах, типова помилка і як її виправити, перевірка, завдання для глядача. Без обіцянок заробітку.",
].join("\n\n");

/** One idea is one draft: pressing again opens it with the parent's own changes. Nothing is prepared or paid for here. */
export async function draftCourse(actor: Actor, input: { run: string; index: number }): Promise<{ href: string }> {
  const { familyId } = actor, run = (await readCourseRuns(familyId)).find(r => r.id === input.run), idea = run?.plan?.ideas[input.index];
  if (!run || !idea) throw new GrowthAuthError("not_found");
  const mark = `course:${input.index}`, id = documentId(`${run.id}:${mark}`);
  if (!await readStudioFormDraft(familyId, id)) await saveStudioFormDraft(familyId, id, null, studioValues({ id, kind: "adult", title: idea.title, text: ideaText(idea), count: idea.modules.length, subjectId: null, format: "documentary", minutes: 5 }, 12, null));
  await markTaken(familyId, COURSE_CHOICE, run.id, mark);
  return { href: `/parent/studio/new?draft=${id}&from=${encodeURIComponent("/parent/youtube-growth?kind=adult&tab=team&goal=course")}` };
}
