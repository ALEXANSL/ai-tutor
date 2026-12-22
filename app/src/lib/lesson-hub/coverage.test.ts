import { describe, expect, it } from "vitest";
import { applyPlayback, carryOver, coveredMs, gaps, mergeRanges, reachedCoverage, segmentIds, type Playback, type PlaybackEvent } from "./coverage";

const one = [{ id: "a", durationMs: 100_000 }];
const start: Playback = { sessionId: "s", sessions: {}, segmentId: "a", positionMs: 0, covered: {} };
const play = (state: Playback, sequence: number, from: number, to: number, over: Partial<PlaybackEvent> = {}, elapsed = 60_000, segments = one) =>
  applyPlayback(state, { sessionId: "s", sequence, segmentId: "a", fromMs: from * 1000, toMs: to * 1000, rate: 1, ...over }, segments, elapsed);

describe("coverage", () => {
  it("counts 50 of 100 s after 0–40, a repeat of 20–40 and a jump to 90–100 (Q04)", () => {
    const state = play(play(play(start, 1, 0, 40), 2, 20, 40), 3, 90, 100);
    expect(coveredMs(state.covered, one)).toBe(50_000);
    expect(gaps(state.covered.a!, 100_000)).toEqual([[40_000, 90_000]]);
    expect(state.positionMs).toBe(100_000);
  });

  it("keeps 89.9 s below a 90 % threshold and accepts exactly 90 s (Q05)", () => {
    expect(reachedCoverage({ a: [[0, 89_900]] }, one, 90)).toBe(false);
    expect(reachedCoverage({ a: [[0, 90_000]] }, one, 90)).toBe(true);
    expect(reachedCoverage({}, [], 0)).toBe(false);
  });

  it("ignores a repeated event and never moves the position from a stale tab (Q06)", () => {
    const state = play(start, 1, 0, 40);
    expect(play(state, 1, 0, 40)).toBe(state);
    const other = play(state, 9, 60, 70, { sessionId: "old" });
    expect(other).toMatchObject({ positionMs: 40_000, sessionId: "s", sessions: { s: { sequence: 1 }, old: { sequence: 9 } } });
    expect(coveredMs(other.covered, one)).toBe(50_000);
    expect(play(play(state, 3, 50, 60), 2, 40, 50).positionMs).toBe(60_000);
  });

  it("cannot be filled faster than the audio can play", () => {
    expect(coveredMs(play(start, 1, 0, 100, {}, 10_000).covered, one)).toBe(11_500);
    expect(coveredMs(play(start, 1, 0, 100, { rate: 50 }, 10_000).covered, one)).toBe(21_500);
    expect(play(start, 1, 0, 40, { rate: 0 })).toBe(start);
    expect(play(start, 1, 0, Infinity)).toBe(start);
    expect(play(start, 1, 0, 40, { segmentId: "missing" })).toBe(start);
  });

  it("does not credit a repeated event again when more time has passed", () => {
    const state = play(start, 1, 0, 100, {}, 10_000);
    expect(play(state, 1, 0, 100, {}, 60_000)).toBe(state);
    const other = play(state, 1, 0, 5, { sessionId: "tab" });
    expect(play(other, 1, 0, 80, { sessionId: "tab" })).toBe(other);
  });

  it("grants the jitter allowance once, not with every event", () => {
    let state = start;
    for (let i = 0; i < 60; i++) state = play(state, i + 1, i * 1.5, (i + 1) * 1.5, {}, 0);
    expect(coveredMs(state.covered, one)).toBe(1500);
    // Events that arrive early and late in turn still count in full.
    let jitter = start;
    for (let i = 0; i < 10; i++) jitter = play(jitter, i + 1, i * 10, (i + 1) * 10, {}, i % 2 ? 11_000 : 9_000);
    expect(coveredMs(jitter.covered, one)).toBe(100_000);
  });

  it("clamps, sorts and joins ranges", () => {
    expect(mergeRanges([[50, 60], [-5, 10], [10, 20], [55, 900], [30, 30]], 100)).toEqual([[0, 20], [50, 100]]);
  });

  it("keeps unchanged slides after a republication and treats the changed one as new (Q35)", () => {
    const before = segmentIds(["x", "y", "x"]).map(id => ({ id, durationMs: 1000 }));
    expect(new Set(before.map(s => s.id)).size).toBe(3);
    const state: Playback = { ...start, segmentId: "y:0", positionMs: 700, covered: { "x:0": [[0, 1000]], "y:0": [[0, 700]] } };
    const after = segmentIds(["x", "new", "x"]).map(id => ({ id, durationMs: 1000 }));
    expect(carryOver(state, before, after)).toMatchObject({ segmentId: "new:0", positionMs: 0, covered: { "x:0": [[0, 1000]] } });
    expect(carryOver(state, before, after).covered).not.toHaveProperty("y:0");
    expect(carryOver(state, before, before)).toEqual(state);
    expect(carryOver(state, before, [])).toMatchObject({ segmentId: "", covered: {} });
  });
});
