import "server-only";
import { BRAINSTORM_TYPE, displayTitle, isArchived, type BrainstormMessage, type OwnerDecision, type Summary } from "@/lib/brainstorm";
import { fragmentsOf } from "@/lib/brainstorm-search";
import { recall, type Recall } from "@/lib/jarvis-recall";
import { DEEP_SEARCH_LIMIT } from "@/server/brainstorm/search";
import { forFamily } from "@/server/db/family-scope";

type Row = {
  id: string; created_at: string; question: string | null; title: string | null; state: string | null; archived: boolean | null; updated: string | null; based: string | null;
  summary: Partial<Summary> | null; messages: BrainstormMessage[] | null; decisions: OwnerDecision[] | null; forgotten: string[] | null;
};

/** The family's earlier discussion this message goes on with. Private ones never leave the database. Call only after the parent guard. */
export async function recallFor(familyId: string, message: string): Promise<Recall> {
  const { data, error } = await forFamily(familyId)
    .select("jobs", "id, created_at, question:payload->>question, title:payload->>title, state:payload->>state, archived:payload->archived, updated:payload->>updatedAt, based:payload->basedOn->>id, summary:payload->summary, messages:payload->messages, decisions:payload->decisions, forgotten:payload->forgotten")
    .eq("type", BRAINSTORM_TYPE).not("payload", "cs", JSON.stringify({ private: true }))
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(DEEP_SEARCH_LIMIT)
    .returns<Row[]>();
  if (error) throw new Error("Не вдалося прочитати попередні розмови.");
  return recall(message, (data ?? []).map(r => ({
    id: r.id, title: displayTitle({ title: r.title ?? undefined, question: r.question ?? "" }) || "Без назви", question: r.question ?? "", updatedAt: r.updated ?? r.created_at,
    archived: isArchived({ archived: r.archived, state: r.state ?? "paused" }), basedOnId: r.based, said: fragmentsOf(r),
  })));
}
