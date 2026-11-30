import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { studioStateLabels, type StudioState } from "@/lib/studio";

/** D-144: one launched preparation queue (a week or a few days of diary lessons).
 * The queue is only a record of what was launched; every item is an ordinary
 * Studio project that runs on its own ("start and forget"). */
export const PREP_QUEUE = "studio.prep-queue";
export interface PrepQueueItem { label: string; date: string; projectId: string | null; error: string | null }
export interface PrepQueue { version: 1; createdAt: string; budgetUsd: number; items: PrepQueueItem[] }
export interface PrepQueueView extends PrepQueue { id: string; items: (PrepQueueItem & { state: string | null; stateLabel: string; spentUsd: number })[] }

export async function savePrepQueue(familyId: string, id: string, queue: PrepQueue) {
  const scope = forFamily(familyId);
  const inserted = await scope.insert("jobs", { id, type: PREP_QUEUE, status: "done", payload: queue });
  if (!inserted.error) return;
  if (inserted.error.code !== "23505") throw new Error("Не вдалося зберегти чергу підготовки.");
  const updated = await scope.update("jobs", { payload: queue }).eq("id", id).eq("type", PREP_QUEUE);
  if (updated.error) throw new Error("Не вдалося оновити чергу підготовки.");
}

/** The latest queues with the live state of each Studio project. */
export async function listPrepQueues(familyId: string, limit = 3): Promise<PrepQueueView[]> {
  const scope = forFamily(familyId);
  const { data, error } = await scope.select("jobs", "id,payload").eq("type", PREP_QUEUE).order("created_at", { ascending: false }).limit(limit).returns<{ id: string; payload: PrepQueue }[]>();
  if (error) throw new Error("Не вдалося прочитати черги підготовки.");
  const queues = (data ?? []).filter(row => row.payload?.version === 1);
  const ids = [...new Set(queues.flatMap(row => row.payload.items.flatMap(item => item.projectId ? [item.projectId] : [])))];
  const states = new Map<string, { state: string; spent: number }>();
  if (ids.length) {
    const projects = await scope.select("jobs", "id,state:payload->>state,spent:payload->>spentUsd").in("id", ids).returns<{ id: string; state: string; spent: string | number | null }[]>();
    if (projects.error) throw new Error("Не вдалося прочитати стан уроків черги.");
    for (const row of projects.data ?? []) states.set(row.id, { state: row.state, spent: Number(row.spent) || 0 });
  }
  return queues.map(row => ({ ...row.payload, id: row.id, items: row.payload.items.map(item => {
    const found = item.projectId ? states.get(item.projectId) : undefined;
    const state = found?.state ?? null;
    return { ...item, state, spentUsd: found?.spent ?? 0, stateLabel: item.error ? "Не поставлено" : state && state in studioStateLabels ? studioStateLabels[state as StudioState] : "Невідомо" };
  }) }));
}

/** D-144: the book each subject's lessons are based on, as the Studio picks it
 * (a textbook first, otherwise another material marked for lessons). */
export async function subjectBaseMaterials(familyId: string): Promise<Map<string, string>> {
  const { data, error } = await forFamily(familyId).select("materials", "subject_id,kind,title,name,added_at")
    .eq("use_in_lessons", true).in("status", ["ready", "ready_partial"]).order("added_at", { ascending: false })
    .returns<{ subject_id: string | null; kind: string | null; title: string | null; name: string }[]>();
  if (error) return new Map();
  const result = new Map<string, string>();
  const rows = [...(data ?? [])].sort((a, b) => Number(b.kind === "textbook") - Number(a.kind === "textbook"));
  for (const row of rows) if (row.subject_id && !result.has(row.subject_id)) result.set(row.subject_id, `${row.kind === "textbook" ? "підручник" : "матеріал"} «${(row.title || row.name).slice(0, 80)}»`);
  return result;
}
