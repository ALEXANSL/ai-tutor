import "server-only";
import { BRAINSTORM_TYPE, type BrainstormMessage, type OwnerDecision, type Summary } from "@/lib/brainstorm";
import { fragmentsOf, type Fragment } from "@/lib/brainstorm-search";
import { forFamily } from "@/server/db/family-scope";

/** Transcripts are the heaviest part of a row, so only this many newest discussions are read in depth. */
export const DEEP_SEARCH_LIMIT = 200;

/** What was said in the family's discussions, by discussion id. Call only after the parent guard and only for a search. */
export async function searchableFragments(familyId: string): Promise<{ byRoom: Map<string, Fragment[]>; limited: boolean }> {
  const { data, error } = await forFamily(familyId)
    .select("jobs", "id, summary:payload->summary, messages:payload->messages, decisions:payload->decisions, forgotten:payload->forgotten, private:payload->private")
    .eq("type", BRAINSTORM_TYPE).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(DEEP_SEARCH_LIMIT + 1)
    .returns<{ id: string; summary: Partial<Summary> | null; messages: BrainstormMessage[] | null; decisions: OwnerDecision[] | null; forgotten: string[] | null; private: boolean | null }[]>();
  if (error) throw new Error("Не вдалося прочитати зміст обговорень.");
  const rows = data ?? [];
  return { byRoom: new Map(rows.slice(0, DEEP_SEARCH_LIMIT).map(r => [r.id, r.private === true ? [] : fragmentsOf(r)])), limited: rows.length > DEEP_SEARCH_LIMIT };
}
