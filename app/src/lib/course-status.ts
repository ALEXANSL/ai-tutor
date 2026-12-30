import { studioActive, type StudioState } from "./studio";

/**
 * D-227 (Alex 2026-12-18: «біля назви потрібно індикатор: готується, на паузі, готово, потрібна увага»):
 * one status of a whole course, shown next to its title without opening the modules.
 */
export type CourseStatusKey = "draft" | "preparing" | "paused" | "attention" | "ready" | "visible" | "off" | "archived";
export interface CourseStatus { key: CourseStatusKey; label: string }

/** How the presentation modules of a course stand. */
export interface ModuleCounts { youtubeUploads?: number; total: number; ready: number; working: number; stopped: number; failed: number; notStarted: number }

export type ModuleStateKey = "ready" | "published" | "working" | "stopped" | "failed" | "not_started";
export const moduleStateLabels: Record<ModuleStateKey, string> = {
  ready: "Готово", published: "Опубліковано", working: "Готується", stopped: "На паузі", failed: "Потрібна увага", not_started: "Ще не почато",
};

/** A module stopped by the parent («Зупинити») is on pause, not broken. */
export function moduleStateKey(deck: { state: string; error?: string | null; parentStopped?: boolean; published?: boolean | string | null } | null | undefined): ModuleStateKey {
  if (!deck) return "not_started";
  if (deck.state === "processing") return "working";
  if (deck.state === "ready") return deck.published === true || deck.published === "true" ? "published" : "ready";
  return deck.parentStopped === true || /^Підготовку зупинено/u.test(deck.error ?? "") ? "stopped" : "failed";
}

export function countModules(keys: ModuleStateKey[]): ModuleCounts {
  const n = (...match: ModuleStateKey[]) => keys.filter(key => match.includes(key)).length;
  return { total: keys.length, ready: n("ready", "published"), working: n("working"), stopped: n("stopped"), failed: n("failed"), notStarted: n("not_started") };
}

export function courseStatus(p: { state: StudioState; archived?: boolean; visible?: boolean; modules?: ModuleCounts | null }): CourseStatus {
  const m = p.modules;
  if (p.archived) return { key: "archived", label: "В архіві" };
  if (p.state === "plan_ready") return { key: "draft", label: "Чернетка · план чекає на тебе" };
  if (p.state === "failed" || p.state === "needs_changes" || (m && m.failed > 0)) return { key: "attention", label: "Потрібна увага" };
  if (studioActive(p.state) || (m && m.working > 0)) return { key: "preparing", label: "Готується" };
  if (p.state === "paused" || (m && m.stopped > 0)) return { key: "paused", label: "На паузі" };
  if (p.visible) return { key: "visible", label: "Дитина бачить" };
  if (p.state === "withdrawn") return { key: "off", label: "Доступ вимкнено" };
  // A finished course of presentations whose modules are not all made yet is still being prepared.
  if (m && m.total > 0 && m.ready < m.total) return { key: "preparing", label: "Готується" };
  return { key: "ready", label: "Готово" };
}

/** Badge colours: red needs the parent, green is done, grey waits, blue works. */
export const courseStatusTone: Record<CourseStatusKey, string> = {
  draft: "border border-dashed border-p-primary bg-p-surface text-p-primary",
  preparing: "bg-p-primary text-white",
  paused: "bg-p-warn text-white",
  attention: "bg-p-danger text-white",
  ready: "bg-p-success text-white",
  visible: "bg-p-success text-white",
  off: "bg-p-muted text-white",
  archived: "border border-p-line bg-p-bg text-p-muted",
};
export const moduleStateTone: Record<ModuleStateKey, string> = {
  ready: courseStatusTone.ready, published: courseStatusTone.visible, working: courseStatusTone.preparing,
  stopped: courseStatusTone.paused, failed: courseStatusTone.attention, not_started: courseStatusTone.archived,
};

/** «Готово 2 · готуються 2 · на паузі 14» — only the parts that are not zero. */
export function moduleSummary(m: ModuleCounts): string {
  return [`готово ${m.ready} з ${m.total}`, m.working && `готуються ${m.working}`, m.stopped && `на паузі ${m.stopped}`,
    m.failed && `потрібна увага ${m.failed}`, m.notStarted && `ще не почато ${m.notStarted}`].filter(Boolean).join(" · ");
}
