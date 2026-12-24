"use server";
import { z } from "zod";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { MAX_DECISION_LENGTH } from "@/lib/brainstorm";
import { GRANT_DAYS, GRANT_LIMITS, GRANT_MODES, StaleGrantError, changeGrant, type GrantChange } from "@/lib/grant";
import { MAX_LESSON_LENGTH } from "@/lib/lesson";
import { requireParentAccess } from "@/server/auth/guards";
import { change } from "@/server/brainstorm/service";
import { StaleHandoffError, acceptByRule, acceptWork, checkResults, handOver, learn, returnWork, undoAccepted, withdraw } from "@/server/jarvis/handoff";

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
  status: "error", message: e instanceof Error ? e.message : "Не вдалося зберегти. Спробуй ще раз.", ...(e instanceof StaleHandoffError || e instanceof StaleGrantError ? { stale: true } : {}),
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
    if (teach) {
      try { await learn(familyId, sessionId, at, teach); }
      catch (e) { console.error("lesson not saved", e); return { status: "error", stale: true, message: "Роботу повернуто, але правило не збережено. Додай його на сторінці «Уроки агентів»." }; }
    }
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
    return { status: "ok", found };
  }
  catch (e) { return failed(e) as Extract<DecisionResult, { status: "error" }>; }
}

const grantSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("grant"), terms: z.strictObject({
    mode: z.enum(GRANT_MODES), owners: z.array(z.enum(["claude", "codex"])).min(1).max(2),
    days: z.literal(GRANT_DAYS), max: z.literal(GRANT_LIMITS),
  }) }),
  z.strictObject({ kind: z.literal("pause") }), z.strictObject({ kind: z.literal("resume") }), z.strictObject({ kind: z.literal("revoke") }), z.strictObject({ kind: z.literal("decline") }),
]);

/** JARVIS M3: only the parent gives, pauses or takes back the right to accept results without asking. */
export async function grantAction(sessionId: string, seen: string | null, input: GrantChange): Promise<DecisionResult> {
  const { familyId } = await requireParentAccess();
  const parsed = grantSchema.safeParse(input);
  if (!id.safeParse(sessionId).success || !z.iso.datetime().nullable().safeParse(seen).success || !parsed.success) return { status: "error", message: "Перевір умови дозволу." };
  try { await change(familyId, sessionId, s => changeGrant(s, parsed.data, seen, new Date())); return { status: "ok" }; }
  catch (e) { return failed(e); }
}
