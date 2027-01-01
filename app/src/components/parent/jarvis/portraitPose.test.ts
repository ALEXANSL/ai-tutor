import { expect, it } from "vitest";
import { createPortraitMotion } from "./portraitPose";

it("interpolates articulation and releases it after a pause or interruption", () => {
  const motion = createPortraitMotion(() => .5);
  motion.reset(0);
  const p = motion.step(40, "speaking", "open");
  expect(p.opening).toBeGreaterThan(0);
  expect(p.opening).toBeLessThan(1);
  const round = motion.step(80, "speaking", "round");
  expect(round.width).toBeLessThan(p.width);
  expect(round.width).toBeGreaterThan(.73);
  const paused = motion.step(120, "listening", "open"); // stale mouth; listening overrides
  expect(paused.opening).toBeLessThan(round.opening);
  expect(paused.opening).toBeGreaterThan(0);
  let rest = paused;
  for (let t = 160; t <= 600; t += 40) rest = motion.step(t, "idle", "open");
  expect(rest.opening).toBeLessThan(.001);
  expect(rest.width).toBeCloseTo(1, 3);
});

it("uses irregular blinks with a possible second blink and resets after hiding", () => {
  const values = [0, 0, .5, .5, .5, .5, .75, .5, .5, .5];
  const motion = createPortraitMotion(() => values.shift() ?? .5);
  motion.reset(0);
  expect(motion.step(1900, "idle", "rest").blink).toBe(0);
  expect(motion.step(2075, "idle", "rest").blink).toBe(1);
  expect(motion.step(2220, "idle", "rest").blink).toBe(0);
  expect(motion.step(2345, "idle", "rest").blink).toBe(1);
  expect(motion.step(2500, "idle", "rest").blink).toBe(0);
  motion.reset(10000);
  expect(motion.step(10040, "idle", "rest").blink).toBe(0);
});

it("smiles briefly, considers after a delay, and settles to a neutral gaze", () => {
  const motion = createPortraitMotion(() => .5);
  motion.reset(0);
  let p = motion.step(0, "idle", "rest", 0);
  for (let t = 40; t <= 600; t += 40) p = motion.step(t, "idle", "rest", 0);
  expect(p.smile).toBeGreaterThan(.7);
  p = motion.step(640, "thinking", "rest", 0, 640);
  expect(p.gazeY).toBe(0);
  for (let t = 680; t <= 1600; t += 40) p = motion.step(t, "thinking", "rest", 0, 640);
  expect(p.gazeY).toBeLessThan(-.4);
  expect(p.smile).toBeLessThan(.02);
  for (let t = 1640; t <= 2600; t += 40) p = motion.step(t, "idle", "rest", 0, 640);
  expect(Math.abs(p.gazeY)).toBeLessThan(.02);
});
