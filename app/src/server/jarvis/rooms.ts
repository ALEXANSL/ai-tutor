import "server-only";
import { BRAINSTORM_TYPE } from "@/lib/brainstorm";
import { overviewLimit, type OverviewRoom } from "@/lib/jarvis";
import { forFamily } from "@/server/db/family-scope";

type Row = {
  id: string;
  created_at: string;
  question: string | null;
  title: string | null;
  state: string | null;
  archived: boolean | null;
  round: number | null;
  updated: string | null;
};

// Called only after the parent guard. Keep the full catalogue off the dashboard.
export async function overviewRooms(familyId: string): Promise<OverviewRoom[]> {
  const { data, error } = await forFamily(familyId)
    .select("jobs", "id, created_at, question:payload->>question, title:payload->>title, state:payload->>state, archived:payload->archived, round:payload->round, updated:payload->>updatedAt")
    .eq("type", BRAINSTORM_TYPE)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(overviewLimit)
    .returns<Row[]>();
  if (error) throw new Error("Не вдалося прочитати обговорення.");
  return (data ?? []).map(r => ({
    id: r.id, question: r.question ?? "", title: r.title, state: r.state ?? "paused",
    archived: typeof r.archived === "boolean" ? r.archived : null,
    round: Number(r.round) || 0, updatedAt: r.updated ?? r.created_at,
  }));
}
