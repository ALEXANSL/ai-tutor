import "server-only";
import { BRAINSTORM_TYPE, displayTitle } from "@/lib/brainstorm";
import type { Grant } from "@/lib/grant";
import { forFamily } from "@/server/db/family-scope";

export interface GivenRight { roomId: string; room: string; grant: Grant }

/** Every right the parent has given. Call only after requireParentAccess(). */
export async function givenRights(familyId: string): Promise<GivenRight[]> {
  const { data, error } = await forFamily(familyId)
    .select("jobs", "id, question:payload->>question, title:payload->>title, grant:payload->acceptGrant")
    .eq("type", BRAINSTORM_TYPE).not("payload->acceptGrant", "is", null)
    .order("created_at", { ascending: false }).limit(100)
    .returns<{ id: string; question: string | null; title: string | null; grant: Grant }[]>();
  if (error) throw new Error("Не вдалося прочитати повноваження.");
  return (data ?? []).map(r => ({ roomId: r.id, room: displayTitle({ title: r.title ?? undefined, question: r.question ?? "" }) || "Без назви", grant: r.grant }));
}
