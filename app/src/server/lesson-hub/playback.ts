import "server-only";
import { randomUUID } from "node:crypto";
import type { PlayedStretch } from "@/lib/lesson-hub/contracts";
import { applyPlayback, carryOver, type Playback, type Segment } from "@/lib/lesson-hub/coverage";
import type { FamilyScope } from "@/server/db/family-scope";
import { readProgress, updateProgress, type HubOwner, type StoredProgress } from "./store";

/** A tab that has been silent for a day is forgotten; it simply opens a new session. */
const SESSION_MS = 24 * 3600_000;
/** This close to the end a slide counts as heard, so she continues from the next one. */
const END_MS = 1000;

/**
 * A new listening session for one tab: it now owns the position. The lengths of the slides are
 * measured once per lesson version and kept with the progress. `now` is the arrival of the request,
 * because the audio already plays while the lengths are being measured.
 */
export async function openPlayback(owner: HubOwner, contentVersion: string, ids: readonly string[], durations: () => Promise<number[]>, now: number, scope?: FamilyScope) {
  const sessionId = randomUUID();
  const known = (await readProgress(owner, contentVersion, scope)).current?.state.segments;
  const lengths = known ? [] : await durations();
  const segments: readonly Segment[] = known ?? ids.map((id, i) => ({ id, durationMs: Math.round(lengths[i]! * 1000) }));
  const saved = await updateProgress(owner, contentVersion, (current, earlier) => {
    const playback: Playback = current?.playback
      ?? (earlier ? carryOver(earlier.state.playback, earlier.state.segments, segments) : { sessionId, sessions: {}, segmentId: segments[0]!.id, positionMs: 0, covered: {} });
    const clocks = Object.fromEntries(Object.entries(current?.clocks ?? {}).filter(([, at]) => now - at < SESSION_MS));
    const sessions = Object.fromEntries(Object.entries(playback.sessions).filter(([id]) => id in clocks));
    return { playback: { ...playback, sessionId, sessions }, segments, clocks: { ...clocks, [sessionId]: now } };
  }, scope);
  return { sessionId, revision: saved!.revision };
}

/** `unknown`: the session was never opened for this viewer and version, or is long gone. */
export type RecordResult = { status: "unknown" } | { status: "ok"; revision: number; current: boolean };

/** Adds what a tab has played since its last message. Sending the same stretches again changes nothing. */
export async function recordPlayback(owner: HubOwner, contentVersion: string, sessionId: string, stretches: readonly PlayedStretch[], now: number, scope?: FamilyScope): Promise<RecordResult> {
  const saved = await updateProgress(owner, contentVersion, state => {
    const clock = state?.clocks[sessionId];
    if (!state || clock === undefined) return state;
    let playback = state.playback, left = Math.max(0, now - clock);
    const fresh = stretches.filter(s => s.sequence > (playback.sessions[sessionId]?.sequence ?? 0));
    fresh.forEach((stretch, i) => {
      const segment = state.segments[stretch.slide];
      if (!segment) return;
      // Several stretches of a reconnected tab share the time that has really passed.
      const elapsed = i === fresh.length - 1 ? left : Math.min(left, (stretch.toMs - stretch.fromMs) / Math.min(stretch.rate, 2));
      left -= elapsed;
      playback = applyPlayback(playback, { sessionId, sequence: stretch.sequence, segmentId: segment.id, fromMs: stretch.fromMs, toMs: stretch.toMs, rate: stretch.rate }, state.segments, elapsed);
    });
    return playback === state.playback ? state : { ...state, playback, clocks: { ...state.clocks, [sessionId]: Math.max(clock, now) } };
  }, scope);
  if (!saved || !(sessionId in saved.state.clocks)) return { status: "unknown" };
  return { status: "ok", revision: saved.revision, current: saved.state.playback.sessionId === sessionId };
}

export interface ResumePoint { slide: number; ms: number; seen: number; revision: number }

/** Where to continue, also after the lesson was published again. */
export function resumePoint({ current, earlier }: { current: StoredProgress | null; earlier: StoredProgress | null }, ids: readonly string[]): ResumePoint | null {
  const stored = current ?? earlier;
  if (!stored || !ids.length) return null;
  const { playback, segments } = stored.state;
  // Lengths of new slides are not measured yet; the position on an unchanged slide needs only its own.
  const now = ids.map(id => segments.find(s => s.id === id) ?? { id, durationMs: 0 });
  const moved = carryOver(playback, segments, now);
  const at = ids.indexOf(moved.segmentId);
  const seen = ids.reduce((last, id, i) => moved.covered[id]?.length ? i + 1 : last, 0);
  const revision = current?.revision ?? 0, length = now[at]?.durationMs ?? 0;
  if (length && moved.positionMs >= length - END_MS) return { slide: at + 1 < ids.length ? at + 1 : 0, ms: 0, seen, revision };
  return { slide: Math.max(0, at), ms: moved.positionMs, seen, revision };
}

/** The page never waits for or breaks on it: without an answer the device's own position is used. */
export async function readResumePoint(owner: HubOwner, contentVersion: string, ids: readonly string[]): Promise<ResumePoint | null> {
  try { return resumePoint(await readProgress(owner, contentVersion), ids); }
  catch (error) { console.error("lesson hub progress unavailable", error instanceof Error ? error.message : "unknown"); return null; }
}
