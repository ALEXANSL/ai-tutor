import "server-only";
import { localDate } from "@/lib/ai-news";
import { BRAINSTORM_TYPE, displayTitle, type BrainstormSession } from "@/lib/brainstorm";
import { byWaiting, waitingItems, type DeferredIdea, type WaitingItem } from "@/lib/deferred-ideas";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { tasksForParent } from "./handoff";

type Row = {
  id: string; question: string | null; title: string | null; archived: boolean | null; private: boolean | null;
  plan_at: string | null; goal: string | null; answers: BrainstormSession["planAnswers"] | null; ideas: DeferredIdea[] | null; handoffs: BrainstormSession["handoffs"] | null; grant: BrainstormSession["acceptGrant"] | null;
};

/** Call only after requireParentAccess(). Read-only, no AI calls. */
export async function waitingForParent(familyId: string, now = new Date()) {
  const scope = forFamily(familyId);
  const read = (field: string) => scope
    .select("jobs", "id, question:payload->>question, title:payload->>title, archived:payload->archived, private:payload->private, plan_at:payload->devPlan->>createdAt, goal:payload->devPlan->>goal, answers:payload->planAnswers, ideas:payload->ideas, handoffs:payload->handoffs, grant:payload->acceptGrant")
    .eq("type", BRAINSTORM_TYPE).not(field, "is", null)
    .order("created_at", { ascending: false }).limit(200).returns<Row[]>();
  const [timeZone, ...reads] = await Promise.all([getFamilyTimezone(scope), read("payload->devPlan"), read("payload->ideas"), read("payload->handoffs")]);
  // One discussion can come back from several reads; it must not remind twice.
  const rows = new Map<string, Row>();
  for (const { data, error } of reads) {
    if (error) throw new Error("Не вдалося прочитати, що чекає на відповідь.");
    for (const r of data ?? []) if (r.private !== true) rows.set(r.id, r);
  }
  const list = [...rows.values()];
  const title = (r: Row) => displayTitle({ title: r.title ?? undefined, question: r.question ?? "" }) || "Без назви";
  const tasks = await tasksForParent(familyId, list.map(r => ({
    id: r.id, plan: r.plan_at, handoffs: r.handoffs, grant: r.grant, approved: Boolean(r.plan_at && r.answers?.some(a => a.plan === r.plan_at && a.status === "approved")),
  })), now);
  const items = waitingItems(list.map(r => ({
    id: r.id, title: title(r), archived: r.archived === true,
    plan: r.plan_at ? { createdAt: r.plan_at, goal: r.goal ?? "" } : null, answers: r.answers, ideas: r.ideas,
  })), localDate(now, timeZone), timeZone);
  return [...items, ...tasks.map(({ at, ...t }): WaitingItem => ({ ...t, room: title(rows.get(t.roomId)!), since: localDate(new Date(at), timeZone) }))].sort(byWaiting);
}
