"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireParentAccess } from "@/server/auth/guards";
import { continueSession, createSession, updateCatalog, deleteSession, finishSession, pauseSession, planDevelopment, runRound } from "@/server/brainstorm/service";
import { DEFAULT_ROUNDS, type BrainstormSession } from "@/lib/brainstorm";

export type BrainstormResult = { status: "ok"; session: BrainstormSession } | { status: "error"; message: string };
export type CreateState = { status: "idle" | "error"; message?: string };

const id = z.string().uuid();
const fail = (e: unknown): BrainstormResult => ({ status: "error", message: e instanceof Error ? e.message : "Дію не виконано. Спробуйте ще раз." });

/** D-152: a new brainstorm; the session page starts the rounds. */
export async function createBrainstormAction(_: CreateState, form: FormData): Promise<CreateState> {
  const { familyId } = await requireParentAccess();
  const question = String(form.get("question") ?? "").trim();
  if (question.length < 5) return { status: "error", message: "Напишіть питання або ідею (хоча б кілька слів)." };
  if (question.length > 8000) return { status: "error", message: "Питання задовге: до 8000 символів." };
  let sessionId: string;
  const from = String(form.get("from") ?? "");
  const basedOn = id.safeParse(from).success ? from : undefined;
  try { sessionId = (await createSession(familyId, question, Number(form.get("rounds") ?? DEFAULT_ROUNDS), basedOn)).id; }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Не вдалося створити сесію." }; }
  redirect(`/parent/brainstorm/${sessionId}`);
}

export async function runBrainstormRoundAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await runRound(familyId, sessionId) }; } catch (e) { return fail(e); }
}

export async function continueBrainstormAction(sessionId: string, comment: string, rounds: number): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  if (comment.length > 8000) return { status: "error", message: "Коментар задовгий: до 8000 символів." };
  try { return { status: "ok", session: await continueSession(familyId, sessionId, comment, rounds) }; } catch (e) { return fail(e); }
}

export async function finishBrainstormAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await finishSession(familyId, sessionId) }; } catch (e) { return fail(e); }
}

export async function pauseBrainstormAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await pauseSession(familyId, sessionId) }; } catch (e) { return fail(e); }
}

export async function deleteBrainstormAction(sessionId: string): Promise<void> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return;
  await deleteSession(familyId, sessionId);
  redirect("/parent/brainstorm");
}

/** D-169: «Почати розробку» — Claude and Codex agree who builds what. */
export async function planDevelopmentAction(sessionId: string): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  try { return { status: "ok", session: await planDevelopment(familyId, sessionId) }; } catch (e) { return fail(e); }
}

/** D-168: rename, file under a topic, archive or restore a discussion. */
export async function updateBrainstormCatalogAction(sessionId: string, change: { title?: string; topic?: string; archived?: boolean }): Promise<BrainstormResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідома сесія." };
  if (change.title !== undefined && change.title.length > 200) return { status: "error", message: "Назва задовга." };
  try { return { status: "ok", session: await updateCatalog(familyId, sessionId, change) }; } catch (e) { return fail(e); }
}
