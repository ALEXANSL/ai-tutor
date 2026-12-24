"use server";
import { z } from "zod";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { MAX_DECISION_LENGTH } from "@/lib/brainstorm";
import { requireParentAccess } from "@/server/auth/guards";
import { StaleHandoffError, acceptWork, checkResults, handOver, returnWork, withdraw } from "@/server/jarvis/handoff";

const id = z.uuid();
const seenSchema = z.strictObject({ plan: z.iso.datetime(), task: z.string().min(1).max(20), version: z.int().nonnegative() });
const answerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("handOver") }),
  z.strictObject({ kind: z.literal("accept") }),
  // The parent has checked himself that the agent stopped; the app cannot stop it.
  z.strictObject({ kind: z.literal("withdraw"), stopped: z.literal(true) }),
  z.strictObject({ kind: z.literal("return"), remark: z.string().trim().min(3).max(MAX_DECISION_LENGTH) }),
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
  try {
    if (a.kind === "handOver") await handOver(familyId, sessionId, at);
    else if (a.kind === "accept") await acceptWork(familyId, sessionId, at);
    else if (a.kind === "withdraw") await withdraw(familyId, sessionId, at);
    else await returnWork(familyId, sessionId, at, a.remark);
    return { status: "ok" };
  } catch (e) { return failed(e); }
}

/** Looks for results on GitHub. */
export async function checkResultsAction(sessionId: string): Promise<{ status: "ok"; found: number } | Extract<DecisionResult, { status: "error" }>> {
  const { familyId } = await requireParentAccess();
  if (!id.safeParse(sessionId).success) return { status: "error", message: "Невідоме обговорення." };
  try { return { status: "ok", found: await checkResults(familyId, sessionId) }; }
  catch (e) { return failed(e) as Extract<DecisionResult, { status: "error" }>; }
}
