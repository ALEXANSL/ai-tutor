"use server";
import { z } from "zod";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { MAX_DECISION_LENGTH, approveBySelf } from "@/lib/brainstorm";
import { MAX_LESSON_LENGTH } from "@/lib/lesson";
import { requireParentAccess } from "@/server/auth/guards";
import { change } from "@/server/brainstorm/service";
import { StaleHandoffError, acceptByRule, advance, acceptWork, checkResults, handOver, learn, returnWork, undoAccepted, withdraw } from "@/server/jarvis/handoff";

const id = z.uuid();
const seenSchema = z.strictObject({ plan: z.iso.datetime(), task: z.string().min(1).max(20), version: z.int().nonnegative() });
const answerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("handOver") }),
  z.strictObject({ kind: z.literal("accept") }),
  // The parent has checked himself that the agent stopped; the app cannot stop it.
  z.strictObject({ kind: z.literal("withdraw"), stopped: z.literal(true) }),
  z.strictObject({ kind: z.literal("return"), remark: z.string().trim().min(3).max(MAX_DECISION_LENGTH), lesson: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("undo"), remark: z.string().trim().min(3).max(MAX_DECISION_LENGTH), lesson: z.boolean().optional() }),
]);

const failed = (e: unknown): DecisionResult => ({
  status: "error", message: e instanceof Error ? e.message : "Не вдалося зберегти. Спробуй ще раз.", ...(e instanceof StaleHandoffError ? { stale: true } : {}),
});

/** JARVIS M3: one step with one task of an approved plan. Starts no agent and costs nothing. */
export async function handoffAction(sessionId: string, seen: z.infer<typeof seenSchema>, answer: z.infer<typeof answerSchema>): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const input = z.object({ sessionId: id, seen: seenSchema, answer: answerSchema }).safeParse({ sessionId, seen, answer });
  if (!input.success) return { status: "error", message: "Перевір, що введено." };
  const { seen: at, answer: a } = input.data;
  const teach = (a.kind === "return" || a.kind === "undo") && a.lesson ? a.remark : null;
  if (teach && teach.length > MAX_LESSON_LENGTH) return { status: "error", message: `Правило має бути не довшим за ${MAX_LESSON_LENGTH} символів. Скороти зауваження або зніми позначку.` };
  try {
    if (a.kind === "handOver") await handOver(familyId, sessionId, at);
    else if (a.kind === "accept") await acceptWork(familyId, sessionId, at);
    else if (a.kind === "withdraw") await withdraw(familyId, sessionId, at);
    else if (a.kind === "undo") await undoAccepted(familyId, sessionId, at, a.remark);
    else await returnWork(familyId, sessionId, at, a.remark);
    let learned = true;
    if (teach) {
      try { await learn(familyId, sessionId, at, teach); }
      catch (e) { console.error("lesson not saved", e); learned = false; }
    }
    // The answer is saved; the next check picks up what could not move now.
    if (a.kind !== "withdraw") await advance(familyId, sessionId).catch(e => console.error("next tasks not handed over", e));
    if (!learned) return { status: "error", stale: true, message: "Роботу повернуто, але правило не збережено. Додай його на сторінці «Уроки агентів»." };
    return { status: "ok" };
  } catch (e) { return failed(e); }
}

/** Looks for results on GitHub. */
export async function checkResultsAction(sessionId: string): Promise<{ status: "ok"; found: number } | Extract<DecisionResult, { status: "error" }>> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідоме обговорення." };
  try {
    const found = await checkResults(familyId, sessionId);
    await acceptByRule(familyId, sessionId);
    await advance(familyId, sessionId);
    return { status: "ok", found };
  }
  catch (e) { return failed(e) as Extract<DecisionResult, { status: "error" }>; }
}

/** JARVIS goes on by itself, or asks about everything in this discussion. Turning it on moves only what is already approved. */
export async function askAllAction(sessionId: string, on: boolean): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success || typeof on !== "boolean") return { status: "error", message: "Невідоме обговорення." };
  try {
    await change(familyId, sessionId, s => {
      const next = { ...s, askAll: on || undefined };
      return on ? next : approveBySelf(next, new Date().toISOString());
    });
    if (!on) { await acceptByRule(familyId, sessionId); await advance(familyId, sessionId); }
    return { status: "ok" };
  } catch (e) { return failed(e); }
}
