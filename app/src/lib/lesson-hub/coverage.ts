/** Child Hub T7: which part of a narrated lesson was really played. Pure: the server passes in
 * the stored state, the real durations and its own clock, and stores what comes back. */

/** Half-open, in milliseconds of the slide's audio. */
export type Range = readonly [from: number, to: number];
export interface Segment { id: string; durationMs: number }
/** What one tab has already sent: its last event and the jitter allowance it has not used yet. */
export interface SessionMark { sequence: number; slackMs: number }
export interface Playback {
  /** The tab that owns the position. */
  sessionId: string;
  sessions: Readonly<Record<string, SessionMark>>;
  segmentId: string;
  positionMs: number;
  /** Stored as disjoint, sorted ranges per segment. */
  covered: Readonly<Record<string, readonly Range[]>>;
}
/** What the database keeps for one viewer and lesson version. */
export interface HubState {
  playback: Playback;
  /** The slides in order with their measured lengths. */
  segments: readonly Segment[];
  /** Server time of the last accepted message of every open session. */
  clocks: Readonly<Record<string, number>>;
}
export interface PlaybackEvent {
  sessionId: string;
  sequence: number;
  segmentId: string;
  fromMs: number;
  toMs: number;
  rate: number;
}

const MAX_RATE = 2;
/** Network and timer jitter: one allowance per session, refilled only by time that really passed. */
const SLACK_MS = 1500;

/** The same narration keeps its id when slides around it change; a repeated one gets its own. */
export function segmentIds(narrationHashes: readonly string[]) {
  const seen = new Map<string, number>();
  return narrationHashes.map(hash => {
    const nth = seen.get(hash) ?? 0;
    seen.set(hash, nth + 1);
    return `${hash}:${nth}`;
  });
}

export function mergeRanges(ranges: readonly Range[], durationMs: number): Range[] {
  const sorted = ranges
    .map(([from, to]) => [Math.max(0, Math.round(from)), Math.min(durationMs, Math.round(to))] as const)
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of sorted) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

export function gaps(ranges: readonly Range[], durationMs: number): Range[] {
  const result: Range[] = [];
  let at = 0;
  for (const [from, to] of mergeRanges(ranges, durationMs)) {
    if (from > at) result.push([at, from]);
    at = to;
  }
  if (at < durationMs) result.push([at, durationMs]);
  return result;
}

/**
 * Adds one played stretch. `elapsedMs` is the server's time since the previous event of this
 * session: audio cannot play faster than that, so the excess is cut from the start.
 * Coverage from any tab counts, but only the current session moves the position. A repeated or
 * late event returns the same object: the caller must then leave its clock alone as well.
 */
export function applyPlayback(state: Playback, event: PlaybackEvent, segments: readonly Segment[], elapsedMs: number): Playback {
  const segment = segments.find(s => s.id === event.segmentId);
  const numbers = [event.fromMs, event.toMs, event.rate, elapsedMs];
  if (!segment || !numbers.every(Number.isFinite) || event.rate <= 0) return state;
  const mark = state.sessions[event.sessionId];
  if (mark && event.sequence <= mark.sequence) return state;
  const to = Math.min(event.toMs, segment.durationMs);
  const possible = Math.max(0, elapsedMs) * Math.min(event.rate, MAX_RATE) + (mark?.slackMs ?? SLACK_MS);
  const from = Math.max(event.fromMs, to - possible, 0);
  const covered = to > from
    ? { ...state.covered, [segment.id]: mergeRanges([...(state.covered[segment.id] ?? []), [from, to]], segment.durationMs) }
    : state.covered;
  const slackMs = Math.min(SLACK_MS, possible - Math.max(0, to - from));
  const sessions = { ...state.sessions, [event.sessionId]: { sequence: event.sequence, slackMs } };
  return event.sessionId === state.sessionId
    ? { ...state, covered, sessions, segmentId: segment.id, positionMs: Math.max(0, Math.round(to)) }
    : { ...state, covered, sessions };
}

export function coveredMs(covered: Playback["covered"], segments: readonly Segment[]) {
  return segments.reduce((sum, s) => sum + mergeRanges(covered[s.id] ?? [], s.durationMs).reduce((n, [a, b]) => n + b - a, 0), 0);
}

/** Compares whole numbers, so 89.9 % never rounds up to 90 %. An empty lesson is never complete. */
export function reachedCoverage(covered: Playback["covered"], segments: readonly Segment[], percent: number) {
  const total = segments.reduce((sum, s) => sum + s.durationMs, 0);
  return total > 0 && coveredMs(covered, segments) * 100 >= percent * total;
}

/** After a republication: unchanged narration keeps its coverage, the rest is new material. */
export function carryOver(state: Playback, before: readonly Segment[], after: readonly Segment[]): Playback {
  const covered: Record<string, readonly Range[]> = {};
  for (const s of after) {
    const kept = mergeRanges(state.covered[s.id] ?? [], s.durationMs);
    if (kept.length) covered[s.id] = kept;
  }
  const same = after.find(s => s.id === state.segmentId);
  if (same) return { ...state, covered, positionMs: Math.min(state.positionMs, same.durationMs) };
  // The slide itself changed: start it again, at the place it had in the lesson.
  const index = Math.max(0, before.findIndex(s => s.id === state.segmentId));
  const next = after[Math.min(index, after.length - 1)];
  return { ...state, covered, segmentId: next?.id ?? "", positionMs: 0 };
}
