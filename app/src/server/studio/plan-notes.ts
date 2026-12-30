import "server-only";
import { randomUUID } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";

/**
 * D-264 (Alex 2026-12-29: remarks must be possible at every stage): a remark written while the agents
 * are busy with the plan waits in its own row, so it never breaks a paid call in progress. The next
 * background step takes it (see quality.ts).
 */
export const PLAN_NOTE = "studio.plan_note";

export async function addPlanNote(family: string, projectId: string, text: string) {
  const { error } = await forFamily(family).insert("jobs", { id: randomUUID(), type: PLAN_NOTE, status: "done", payload: { projectId, text } });
  if (error) throw new Error("Не вдалося зберегти зауваження. Спробуй ще раз.");
}

export interface PlanNote { id: string; text: string }

/** Remarks not yet handed to the team, oldest first. */
export async function readPlanNotes(family: string, projectId: string): Promise<PlanNote[]> {
  const { data, error } = await forFamily(family).select("jobs", "id,payload").eq("type", PLAN_NOTE).eq("payload->>projectId", projectId)
    .order("created_at", { ascending: true }).limit(20).returns<{ id: string; payload: { text?: string } }[]>();
  if (error) throw new Error("Не вдалося прочитати зауваження до плану.");
  return (data ?? []).map(row => ({ id: row.id, text: row.payload.text?.trim() ?? "" }));
}

/** Called only after the remarks are saved. False means the queue still needs cleanup.
 * The ready-plan action has already scheduled a worker; the worker must stop on failure
 * rather than keep checkpointing the same rows. Never inspect or expose database details. */
export async function removePlanNotes(family: string, notes: PlanNote[]): Promise<boolean> {
  if (!notes.length) return true;
  try {
    const { error } = await forFamily(family).delete("jobs").eq("type", PLAN_NOTE).in("id", notes.map(note => note.id));
    return !error;
  } catch {
    return false;
  }
}

/** Adds the waiting remarks to the ones the team already works by; a repeated one is kept once. */
export const mergePlanNotes = (current: string[] | undefined, notes: PlanNote[]) =>
  [...new Set([...(current ?? []), ...notes.map(note => note.text).filter(Boolean)])].slice(-20);
