import "server-only";
import { BRAINSTORM_TYPE, displayTitle, isArchived, rememberedSummary, type BrainstormMessage, type OwnerDecision, type Summary } from "@/lib/brainstorm";
import { fragmentsOf } from "@/lib/brainstorm-search";
import { recall, type Recall } from "@/lib/jarvis-recall";
import { remember, type Remembered } from "@/lib/jarvis-remember";
import { DEEP_SEARCH_LIMIT } from "@/server/brainstorm/search";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";

type Row = {
  id: string; created_at: string; question: string | null; title: string | null; state: string | null; archived: boolean | null; updated: string | null; based: string | null; private: boolean | null;
  summary: Partial<Summary> | null; messages: BrainstormMessage[] | null; decisions: OwnerDecision[] | null; forgotten: string[] | null;
};

/** The family's newest discussions with what was said. Private ones never leave the database. */
async function readRooms(familyId: string) {
  const { data, error } = await forFamily(familyId)
    .select("jobs", "id, created_at, question:payload->>question, title:payload->>title, state:payload->>state, archived:payload->archived, updated:payload->>updatedAt, based:payload->basedOn->>id, private:payload->private, summary:payload->summary, messages:payload->messages, decisions:payload->decisions, forgotten:payload->forgotten")
    .eq("type", BRAINSTORM_TYPE).not("payload", "cs", JSON.stringify({ private: true }))
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(DEEP_SEARCH_LIMIT)
    .returns<Row[]>();
  if (error) throw new Error("Не вдалося прочитати попередні розмови.");
  return (data ?? []).filter(r => r.private !== true).map(r => ({
    id: r.id, title: displayTitle({ title: r.title ?? undefined, question: r.question ?? "" }) || "Без назви", question: r.question ?? "", updatedAt: r.updated ?? r.created_at,
    archived: isArchived({ archived: r.archived, state: r.state ?? "paused" }), basedOnId: r.based, state: r.state ?? "paused", verdict: r.summary ? rememberedSummary(r.summary, r.forgotten).verdict ?? null : null, createdAt: r.created_at, said: fragmentsOf(r),
  }));
}

/** The family's earlier discussion this message goes on with. Call only after the parent guard. */
export async function recallFor(familyId: string, message: string): Promise<Recall> {
  const [rooms, timeZone] = await Promise.all([readRooms(familyId), getFamilyTimezone(forFamily(familyId))]);
  return recall(message, rooms, new Date(), timeZone);
}

/** What was already decided about this. Call only after the parent guard. */
export async function rememberFor(familyId: string, message: string): Promise<Remembered[]> {
  const [rooms, timeZone] = await Promise.all([readRooms(familyId), getFamilyTimezone(forFamily(familyId))]);
  return remember(message, rooms.map(({ said, ...r }) => ({ said, item: { ...r, round: 0, costUsd: 0 } })), new Date(), timeZone);
}
