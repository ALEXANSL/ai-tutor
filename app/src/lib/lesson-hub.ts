import { homeworkFeed, schoolEntryDay } from "./homework-feed";
import { schoolTopicMatches } from "./eschool-topic-focus";
import { schoolChildDue, schoolToday, type SchoolEntryView } from "./eschool";

export type HubView = "lesson" | "mission" | "chat" | "homework";
export const HUB_VIEWS: readonly HubView[] = ["lesson", "mission", "chat", "homework"];
export const hubView = (value: string | null): HubView | null => HUB_VIEWS.find(view => view === value) ?? null;

export interface HubHomework { id: string; text: string; due: string; day: string; href: string; /** Given for this very lesson. */ own: boolean }
const MAX_HOMEWORK = 6;

/** The subject's current diary homework for the lesson screen: this lesson's first, then by date, nothing overdue (D-166).
 * The parent's own link decides; otherwise a free match by title, paragraph or pages. Never a guess: the rest stays a choice. */
export function hubHomework(entries: readonly SchoolEntryView[], subjectId: string, homeworkHref: string, lesson: { topicId: string; topics: Parameters<typeof schoolTopicMatches>[1] }, today = schoolToday()): HubHomework[] {
  const feed = homeworkFeed(entries.filter(view => view.entry.subjectId === subjectId && view.entry.source.text.trim()), today, false);
  return [...feed.today, ...feed.week, ...feed.later]
    .map(view => ({ ...view, own: schoolTopicMatches(view.entry, lesson.topics).includes(lesson.topicId) }))
    .sort((a, b) => Number(b.own) - Number(a.own) || schoolEntryDay(a).localeCompare(schoolEntryDay(b)))
    .slice(0, MAX_HOMEWORK)
    .map(view => ({
      id: view.id, own: view.own, text: view.entry.source.text.trim(), due: schoolChildDue(view.entry.source, today) ?? "", day: schoolEntryDay(view),
      href: view.entry.workHref ?? `${homeworkHref}&assignment=${view.id}`,
    }));
}

/** Where the child stopped, kept on this device. `ms`: inside the slide's narration. `revision`: the
 * server's state it matches; `unsaved`: the server does not have this position yet. */
export interface HubProgress { slide: number; seen: number; ms?: number; revision?: number; unsaved?: boolean }
const key = (id: string) => `lesson-hub:${id}`;
export function readHubProgress(id: string, slides: number): HubProgress {
  const empty = { slide: 0, seen: 0 };
  try {
    const value = JSON.parse(localStorage.getItem(key(id)) ?? "null") as Partial<HubProgress> | null;
    if (!value) return empty;
    const whole = (n: unknown, max: number) => typeof n === "number" && Number.isInteger(n) && n >= 0 ? Math.min(n, max) : 0;
    const ms = whole(value.ms, Number.MAX_SAFE_INTEGER), revision = whole(value.revision, Number.MAX_SAFE_INTEGER);
    // A re-made lesson can be shorter than the one she started.
    return { slide: whole(value.slide, Math.max(0, slides - 1)), seen: whole(value.seen, slides), ...(ms ? { ms } : {}), ...(revision ? { revision } : {}), ...(value.unsaved === true ? { unsaved: true } : {}) };
  } catch { return empty; }
}
/** The server's position wins when it is newer: she listened on another device. Never over a position it has not received.
 * Without a revision the device knows of no saved state, so even a place carried over from an earlier version (0) counts. */
export function latestHubProgress(local: HubProgress, server: { slide: number; ms: number; seen: number; revision: number } | null): HubProgress {
  if (!server) return local;
  const seen = Math.max(local.seen, server.seen);
  if (local.unsaved || (local.revision !== undefined && server.revision <= local.revision)) return { ...local, seen };
  return { ...local, slide: server.slide, ms: server.ms, revision: server.revision, seen };
}
export function saveHubProgress(id: string, value: HubProgress) {
  try { localStorage.setItem(key(id), JSON.stringify(value)); } catch { /* private mode: keep it for this visit */ }
}
