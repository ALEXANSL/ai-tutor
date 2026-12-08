import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { WORK_TYPE } from "./store";

/**
 * D-174: at most this many presentations are worked on at the same moment, for every family together.
 * Each step reads and rewrites a large lesson record and may render video; seven decks at once
 * (2026-12-08) used up the database's disk budget and made every page wait 10–30 s.
 */
export const DECK_WORKERS = 1;

/** True when other deck steps already hold every slot. A failed check never stops the work. */
export async function deckSlotsBusy(jobId: string, limit = DECK_WORKERS): Promise<boolean> {
  const { count, error } = await createServiceClient().from("jobs").select("id", { count: "exact", head: true })
    .eq("type", WORK_TYPE).eq("status", "running").gt("locked_until", new Date().toISOString()).neq("id", jobId);
  if (error) return false;
  return (count ?? 0) >= limit;
}

/** 60–90 s, so waiting decks do not all knock at the same second. */
export function deckWaitSeconds(random = Math.random()): number {
  return 60 + Math.floor(random * 31);
}
