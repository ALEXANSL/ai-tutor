import type { DevOwner } from "./brainstorm";

/**
 * JARVIS M4: a standing rule for the agents that grew out of the parent's remark. Only he adds, changes or
 * spreads one. It reaches an agent as a line in the text of its next task; no model is trained or called.
 */
export interface Lesson {
  id: string;
  /** Grows with every change; an answer to an older state is refused. */
  version: number;
  owners: DevOwner[];
  /** Oldest first; the last one is in force. */
  versions: { text: string; at: string }[];
  off?: true;
  source?: { roomId: string; task: string; pr?: number };
}
export const MAX_LESSONS = 30;
export const MAX_LESSON_LENGTH = 500;
export const lessonText = (l: Pick<Lesson, "versions">) => l.versions.at(-1)!.text;

/** One result of an agent that the parent (or his rule) has already judged. */
export interface Judged { owner: DevOwner; at: string; returned: boolean }
export interface Tally { returned: number; total: number }
/** Below this a comparison is chance, and the page says so. */
export const ENOUGH = 5;

export function tally(list: readonly Judged[]): Tally {
  return { returned: list.filter(j => j.returned).length, total: list.length };
}
/** The same agents' results before and since the version in force. A coincidence in time, not a proof. */
export function effect(l: Lesson, judged: readonly Judged[]) {
  const since = l.versions.at(-1)!.at, own = judged.filter(j => l.owners.includes(j.owner));
  return { before: tally(own.filter(j => j.at <= since)), after: tally(own.filter(j => j.at > since)) };
}
