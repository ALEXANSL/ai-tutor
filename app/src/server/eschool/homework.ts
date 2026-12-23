import "server-only";
import { studioReplacementForPath } from "@/server/studio/links";
import type { SchoolEntry } from "@/lib/eschool";
import type { VoiceTarget } from "@/lib/voice";
import { homeworkHref } from "@/lib/homework";
import { lessonLinkFromHref } from "@/server/lesson-hub/target";
import { readSchoolDoc, SCHOOL_ENTRY } from "./store";
import { updateSchoolEntry } from "./service";
export async function schoolAssignment(familyId: string, childId: string, id: string, subjectId?: string) {
  const entry = await readSchoolDoc<SchoolEntry>(familyId, childId, id, SCHOOL_ENTRY);
  if (!entry || entry.source.kind !== "homework" || (subjectId && entry.subjectId !== subjectId)) throw new Error("Завдання не належить цьому предмету або недоступне.");
  return entry;
}
/** `text`: the condition an earlier work was started from, instead of the current one. */
export function schoolAssignmentPrompt(entry: SchoolEntry, text = entry.source.text) {
  const source = { ...entry.source, text };
  return `Допоможи виконати домашнє завдання з предмета «${source.subject}».\n${source.topic ? `Тема: ${source.topic}\n` : ""}Завдання вчителя:\n${source.text}\n\n${source.dueDate ? `Потрібно на ${source.dueDate}.\n` : ""}Поясни відповідь зрозуміло й підготуй результат за умовою завдання.`;
}
export async function schoolHomeworkLaunch(familyId: string, childId: string, id: string): Promise<string | null> {
  const entry = await schoolAssignment(familyId, childId, id);
  if (!entry.source.text || !entry.lessonHref) return null;
  const link = await lessonLinkFromHref(familyId, await studioReplacementForPath(familyId, entry.lessonHref).catch(() => null) ?? entry.lessonHref);
  if (!link || link.subjectId !== entry.subjectId) return null;
  return `${homeworkHref(link.target)}&assignment=${id}`;
}
export async function attachSchoolWork(familyId: string, childId: string, assignmentId: string, workId: string, target: VoiceTarget) {
  const entry = await schoolAssignment(familyId, childId, assignmentId);
  await updateSchoolEntry(familyId, childId, assignmentId, entry.revision, { workHref: `${homeworkHref(target)}&work=${workId}&assignment=${assignmentId}`, ...(entry.status === "todo" ? { status: "working" as const } : {}) });
}
