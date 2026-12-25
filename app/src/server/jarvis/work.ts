import "server-only";
import { studioActive, studioStateLabels, type StudioState } from "@/lib/studio";
import { scenarioWorkActive, type ScenarioBrief, type ScenarioWork } from "@/lib/scenario-studio";
import { forFamily } from "@/server/db/family-scope";
import { devStatus, stateNow } from "@/lib/jarvis-dev";
import { STUDIO_FORM_DRAFT } from "@/server/studio/drafts";
import { SCENARIO_SERIES } from "@/server/scenarios/service";
import { listOrders } from "./dev";

/** `you`: the next step is the parent's; `draft`: created, not started, costs nothing yet. */
export type WorkItem = { key: string; section: "studio" | "course-studio" | "scenario-studio" | "dev"; href: string; title: string; status: string; turn: "you" | "agents" | "draft" };
type StudioItem = { id: string; title: string; state: StudioState; lessonCount: number };
type DraftRow = { id: string; title: string | null; count: string | null; adult: string | null };
type SeriesRow = { id: string; title: string | null; brief: ScenarioBrief | null; work: ScenarioWork | null; first: string | null };

const FRESH_DAYS = 30;
const TURN = { you: 0, agents: 1, draft: 2 } as const;
/** A course stops after its plan until the parent agrees; a single lesson goes on by itself. */
export const studioTurn = (p: Pick<StudioItem, "state" | "lessonCount">): "you" | "agents" | null =>
  p.state === "ready" || p.state === "needs_changes" || (p.state === "plan_ready" && p.lessonCount > 1) ? "you" : studioActive(p.state) ? "agents" : null;

export function seriesItem(r: SeriesRow): WorkItem | null {
  const item = { key: r.id, section: "scenario-studio" as const, href: `/parent/scenario-studio/${r.id}`, title: r.title || "Серія без назви" };
  if (r.work && scenarioWorkActive(r.work)) return { ...item, status: r.work.analyze ? "Аналізую тему" : "Пишу сценарії", turn: "agents" };
  if (r.first) return null; // The scripts are planned: the studio itself shows what is next.
  return r.brief ? { ...item, status: "Аналіз готовий, глянь і склади план", turn: "you" } : { ...item, status: "Чернетка, нічого не витрачено", turn: "draft" };
}

/** What every studio is doing now, in one list. Read-only: never wakes or starts anything. */
export async function studioWork(familyId: string, studio: readonly StudioItem[]): Promise<WorkItem[]> {
  const scope = forFamily(familyId), since = new Date(Date.now() - FRESH_DAYS * 86400_000).toISOString();
  const [drafts, series, orders] = await Promise.all([
    scope.select("jobs", "id,title:payload->values->>title,count:payload->values->>lessonCount,adult:payload->values->>audience").eq("type", STUDIO_FORM_DRAFT).eq("status", "done")
      .is("payload->>projectId", null).gte("updated_at", since).order("updated_at", { ascending: false }).limit(10).returns<DraftRow[]>(),
    scope.select("jobs", "id,title:payload->request->>title,brief:payload->brief,work:payload->work,first:payload->episodes->0->>title").eq("type", SCENARIO_SERIES)
      .gte("updated_at", since).order("updated_at", { ascending: false }).limit(30).returns<SeriesRow[]>(),
    listOrders(familyId),
  ]);
  if (drafts.error || series.error) throw new Error("Не вдалося прочитати стан майстерень.");
  const section = (count: number, adult = false) => count > 1 || adult ? "course-studio" as const : "studio" as const;
  return [
    ...studio.flatMap((p): WorkItem[] => {
      const turn = studioTurn(p);
      return turn ? [{ key: p.id, section: section(p.lessonCount), href: `/parent/studio/${p.id}?from=%2Fparent`, title: p.title, status: p.state === "plan_ready" ? "План готовий, чекає на твоє «так»" : studioStateLabels[p.state], turn }] : [];
    }),
    ...orders.flatMap((o): WorkItem[] => {
      const { text, turn } = devStatus(o, stateNow(o, Date.now()));
      return turn === "done" ? [] : [{ key: o.id, section: "dev", href: `/parent/jarvis/dev#order-${o.id}`, title: o.title, status: text, turn }];
    }),
    ...(series.data ?? []).map(seriesItem).filter(item => item !== null),
    ...(drafts.data ?? []).map((d): WorkItem => ({
      key: d.id, section: section(Number(d.count) || 1, d.adult === "adult"), href: `/parent/studio/new?draft=${d.id}&from=%2Fparent`, title: d.title?.trim() || "Без назви", status: "Чернетка, нічого не витрачено", turn: "draft",
    })),
  ].sort((a, b) => TURN[a.turn] - TURN[b.turn]);
}
