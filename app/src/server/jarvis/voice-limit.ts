import "server-only";
import { VOICE_MONTH_USD } from "@/lib/mia-stream";
import { forFamily } from "../db/family-scope";

const PAGE = 1000;

/** The live talk has its own monthly limit, on top of the family's AI budget. An unreadable spend counts as reached. */
export async function voiceLimitReached(familyId: string, now = new Date()): Promise<boolean> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  let usd = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await forFamily(familyId).select("ai_calls", "cost_usd").eq("role", "mia_voice").gte("created_at", monthStart)
      .order("created_at").order("id").range(from, from + PAGE - 1).returns<{ cost_usd: number | string | null }[]>();
    if (error || !data) return true;
    usd += data.reduce((sum, row) => sum + Number(row.cost_usd ?? 0), 0);
    if (usd >= VOICE_MONTH_USD) return true;
    if (data.length < PAGE) return false;
  }
}
