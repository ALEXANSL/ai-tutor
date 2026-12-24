"use server";
import { z } from "zod";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { MAX_LESSON_LENGTH } from "@/lib/lesson";
import { requireParentAccess } from "@/server/auth/guards";
import { StaleLessonError, addLesson, changeLesson, deleteLesson } from "@/server/jarvis/lessons";

const id = z.uuid();
const text = z.string().trim().min(3).max(MAX_LESSON_LENGTH);
const owners = z.array(z.enum(["claude", "codex"])).min(1).max(2);
const changeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("edit"), text }), z.strictObject({ kind: z.literal("restore"), index: z.int().nonnegative() }),
  z.strictObject({ kind: z.literal("owners"), owners }), z.strictObject({ kind: z.literal("off") }), z.strictObject({ kind: z.literal("on") }),
]);

async function run(work: () => Promise<void>): Promise<DecisionResult> {
  try { await work(); return { status: "ok" }; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося зберегти. Спробуй ще раз.", ...(e instanceof StaleLessonError ? { stale: true } : {}) }; }
}

/** JARVIS M4: only the parent teaches; no AI is called. */
export async function addLessonAction(input: { id: string; text: string; owners: ("claude" | "codex")[] }): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const parsed = z.strictObject({ id, text, owners }).safeParse(input);
  if (!parsed.success) return { status: "error", message: "Напиши правило й вибери, для кого воно." };
  return run(() => addLesson(familyId, parsed.data));
}

export async function changeLessonAction(lessonId: string, seen: number, input: z.input<typeof changeSchema>): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const parsed = changeSchema.safeParse(input);
  if (!id.safeParse(lessonId).success || !z.int().positive().safeParse(seen).success || !parsed.success) return { status: "error", message: "Перевір, що введено." };
  return run(() => changeLesson(familyId, lessonId, seen, parsed.data));
}

export async function deleteLessonAction(lessonId: string): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(lessonId).success) return { status: "error", message: "Невідомий урок." };
  return run(() => deleteLesson(familyId, lessonId));
}
