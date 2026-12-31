import { afterEach, expect, it, vi } from "vitest";
import { createMotion, mouthAt, speechBeat, trackSpeech } from "./speechMotion";

const phrase = (text: string) => ({ text }) as SpeechSynthesisUtterance;
const event = (charIndex = 0) => ({ charIndex }) as SpeechSynthesisEvent;

afterEach(() => { vi.useRealTimers(); });

it("matches common Ukrainian mouth positions", () => {
  expect(Array.from("Мія тут!", mouthAt)).toEqual(["closed", "wide", "open", "rest", "narrow", "round", "narrow", "rest"]);
  expect(mouthAt("ф")).toBe("teeth");
  expect(speechBeat("стр", 0)).toEqual({ mouth: "narrow", end: 3, duration: 175 });
  expect(speechBeat("аа", 0)).toEqual({ mouth: "open", end: 2, duration: 165 });
  expect(speechBeat("!? ", 0)).toEqual({ mouth: "rest", end: 3, duration: 175 });
  expect(speechBeat("а", NaN)).toBeNull();
});

it("waits for audio, follows word boundaries and freezes between pause and resume", () => {
  vi.useFakeTimers();
  const motion = createMotion();
  const speak = vi.fn();
  const track = trackSpeech(motion, speak);
  const u = phrase("А ми тут");
  track.bind(u);
  expect(speak).not.toHaveBeenCalled();
  expect(motion.read()).toBe("rest");
  u.onstart!(event());
  expect(speak).toHaveBeenLastCalledWith(true);
  expect(motion.read()).toBe("open");
  u.onboundary!(event(5));
  vi.advanceTimersByTime(85);
  expect(motion.read()).toBe("round");
  u.onpause!(event());
  u.onboundary!(event(5));
  expect(speak).toHaveBeenLastCalledWith(false);
  expect(motion.read()).toBe("rest");
  expect(vi.getTimerCount()).toBe(0);
  u.onresume!(event(6));
  expect(motion.read()).toBe("round");
  u.onend!(event());
  expect(motion.read()).toBe("rest");
  expect(vi.getTimerCount()).toBe(0);
});

it("does not let a stale end or boundary interrupt the next phrase", () => {
  vi.useFakeTimers();
  const motion = createMotion();
  const done = vi.fn();
  const track = trackSpeech(motion, vi.fn(), done);
  const a = phrase("Я");
  const b = phrase("Ось");
  track.bind(a);
  track.bind(b, true);
  a.onstart!(event());
  b.onstart!(event());
  a.onboundary!(event());
  a.onend!(event());
  expect(motion.read()).toBe("round");
  b.onerror!({} as SpeechSynthesisErrorEvent);
  expect(done).toHaveBeenCalledOnce();
  expect(motion.read()).toBe("rest");
  expect(vi.getTimerCount()).toBe(0);
});

it("ignores cancelled speech even if a queued sentence starts late", () => {
  vi.useFakeTimers();
  const motion = createMotion();
  const track = trackSpeech(motion, vi.fn());
  const u = phrase("Так");
  const next = phrase("А");
  track.bind(u);
  track.bind(next);
  u.onstart!(event());
  track.dispose();
  u.onboundary!(event());
  next.onstart!(event());
  expect(motion.read()).toBe("rest");
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps the speaking status between consecutive sentences", () => {
  vi.useFakeTimers();
  const motion = createMotion();
  const speak = vi.fn();
  const track = trackSpeech(motion, speak);
  const a = phrase("Агов!");
  const b = phrase("Ось.");
  track.bind(a);
  track.bind(b, true);
  a.onstart!(event());
  a.onend!(event());
  expect(motion.read()).toBe("rest");
  expect(speak).not.toHaveBeenCalledWith(false);
  b.onstart!(event());
  b.onend!(event());
  expect(speak).toHaveBeenLastCalledWith(false);
  expect(vi.getTimerCount()).toBe(0);
});

