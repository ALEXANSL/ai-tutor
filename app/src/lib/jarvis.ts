import { isArchived, type CatalogItem } from "./brainstorm";

export function allowance(spent: number, limit: number) {
  if (!Number.isFinite(spent) || !Number.isFinite(limit) || spent < 0 || limit < 0) return null;
  const percent = limit === 0 ? 100 : Math.min(100, 100 * (spent / limit));
  const status = percent >= 100 ? "Ліміт вичерпано" : percent >= 90 ? "Залишилося до 10%"
    : percent >= 75 ? "Залишилося до 25%" : "У межах бюджету";
  return { status, percent, remaining: Math.max(0, limit - spent) };
}

export type OverviewRoom = Pick<CatalogItem, "id" | "question" | "title" | "state" | "archived" | "round" | "updatedAt">;
export const overviewLimit = 50;

export function priorities<T extends OverviewRoom>(rows: readonly T[]) {
  const active = rows.filter(item => !isArchived(item));
  const waiting = active.filter(item => item.state === "paused");
  const ongoing = active.filter(item => item.state !== "paused");
  const newest = (a: T, b: T) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  const pausedSlots = 6 - Math.min(2, ongoing.length);
  return {
    sampled: rows.length,
    waiting: waiting.length,
    active: active.length,
    recent: [...waiting.sort(newest).slice(0, pausedSlots), ...ongoing.sort(newest)].slice(0, 6),
  };
}

// Only reconstruct known catalog fields. Never use a caller-provided redirect.
export function roomBack(id: string, params: Record<string, string | string[] | undefined>) {
  if (params.origin === "jarvis") return "/parent#room-" + id;
  if (params.origin !== "catalog") return "/parent/brainstorm";
  const search = new URLSearchParams();
  for (const key of ["view", "topic", "q"]) {
    const v = params[key];
    if (typeof v === "string" && v) search.set(key, v.slice(0, 200));
  }
  return "/parent/brainstorm" + (search.size ? "?" + search : "") + "#room-" + id;
}
