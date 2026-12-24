import "server-only";
import { BRAINSTORM_TYPE, type BrainstormSession } from "@/lib/brainstorm";
import type { PastCase } from "@/lib/grant-trial";
import { forFamily } from "@/server/db/family-scope";
import type { readAssignment } from "./assignment";
import { WITHDRAWN, handoffId, readLogs } from "./handoff";

type Log = Awaited<ReturnType<typeof readAssignment>>["events"];
type Reviews = NonNullable<BrainstormSession["prReviews"]>;
type Past = Omit<PastCase, "roomId" | "task" | "title">;

/** Would the rule have accepted, going by the last finished review of this round before the parent's answer? */
function approved(reviews: Reviews, pr: number, since: string, until: string) {
  const last = reviews.filter(r => r.pr === pr && r.state === "done" && r.at > since && r.at <= until).sort((a, b) => b.at.localeCompare(a.at))[0];
  return last?.verdict === "approve" && !last.missed?.length;
}

/** Every answered result of one task. One taken back without an answer says nothing about quality and is left out. */
export function pastOf(events: Log, reviews: Reviews): Past[] {
  const out: Past[] = [];
  let since = "", open: { owner: Past["owner"]; pr: number } | null = null, answered: Past | null = null;
  for (const { actor, at, command: c } of events) {
    if (c.kind === "deliver") since = at;
    else if (c.kind === "submit" && (actor === "claude" || actor === "codex")) { open = { owner: actor, pr: c.pr }; answered = null; }
    else if ((c.kind === "verify" || c.kind === "revise") && open) {
      if (c.kind === "revise" && c.reason === WITHDRAWN) { open = null; continue; }
      if (!answered) out.push(answered = { owner: open.owner, at, rule: approved(reviews, open.pr, since, at), returned: false, late: false });
      else if (c.kind === "revise") answered.late = true;
      if (c.kind === "revise") { answered.returned = true; answered.remark = c.reason; open = null; }
    }
  }
  return out;
}

/** Call only after requireParentAccess(). Private discussions are left out. Reads only our own log: no GitHub, no AI. */
export async function pastCases(familyId: string): Promise<PastCase[]> {
  const { data, error } = await forFamily(familyId)
    .select("jobs", "id, private:payload->private, handoffs:payload->handoffs, reviews:payload->prReviews")
    .eq("type", BRAINSTORM_TYPE).not("payload->handoffs", "is", null)
    .order("created_at", { ascending: false }).limit(200)
    .returns<{ id: string; private: boolean | null; handoffs: BrainstormSession["handoffs"]; reviews: Reviews | null }[]>();
  if (error) throw new Error("Не вдалося прочитати минулі роботи.");
  const marks = (data ?? []).filter(r => r.private !== true).flatMap(r => (r.handoffs ?? []).map(mark => ({ r, mark, id: handoffId(r.id, mark.plan, mark.task) })));
  const logs = await readLogs(familyId, marks.map(m => m.id));
  return marks.flatMap(({ r, mark, id }) => pastOf(logs.get(id)?.events ?? [], r.reviews ?? []).map(p => ({ ...p, roomId: r.id, task: mark.task, title: mark.title })));
}
