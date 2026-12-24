import "server-only";
import { BRAINSTORM_TYPE } from "@/lib/brainstorm";
import { createServiceClient } from "@/server/supabase/clients";
import { runRound } from "./service";

/** A round is started only with this much time left: cut in the middle, it is paid for and lost. */
const ROUND_MS = 180_000;
const AT_ONCE = 3;
const DAY_MS = 86_400_000;

/**
 * The supervisor's pass (every five minutes): discussions go on while their page is closed, up to the number of
 * rounds the parent allowed. It never starts a discussion and never adds rounds. Those started before this rule
 * have no `goesOn` and still wait for their page, and one forgotten for a day waits too.
 */
export async function superviseDiscussions(now: number, deadline: number): Promise<number> {
  const { data, error } = await createServiceClient().from("jobs").select("id,family_id").eq("type", BRAINSTORM_TYPE)
    .eq("payload->>state", "running").eq("payload->>goesOn", "true").gte("payload->>updatedAt", new Date(now - DAY_MS).toISOString())
    .order("created_at", { ascending: true }).limit(20).returns<{ id: string; family_id: string }[]>();
  if (error) throw new Error("Discussion lookup failed");
  const queue = [...(data ?? [])];
  let rounds = 0;
  const work = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      try {
        for (let last = -1; Date.now() + ROUND_MS <= deadline;) {
          const s = await runRound(row.family_id, row.id, true);
          // The open page or the previous pass holds this round.
          if (s.round === last || (s.busyUntil && Date.parse(s.busyUntil) > Date.now())) break;
          rounds++;
          last = s.round;
          if (s.state !== "running") break;
        }
      } catch (e) { console.warn("discussion deferred", row.id, e instanceof Error ? e.message : e); }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return rounds;
}
