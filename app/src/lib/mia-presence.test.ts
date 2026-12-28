import { it, expect, vi } from "vitest";
import { createPresence, socialIntent } from "./mia-presence";

it("handles short greetings and never consumes a longer request", () => {
  expect(socialIntent("Міа, доброго вечора!")).toBe("hello");
  expect(socialIntent("Привіт, Софіє!", "Софіє")).toBe("hello");
  expect(socialIntent("Привіт, відкрий бібліотеку")).toBeUndefined();
  expect(socialIntent("Скажи до побачення англійською")).toBeUndefined();
  expect(socialIntent("Міа, посміхнись, будь ласка!")).toBe("smile");
});
it("keeps an immediate stop separate from a warm goodbye", () => {
  expect(socialIntent("Стоп, Міа!")).toBe("stop");
  expect(socialIntent("Дякую, до зв’язку!")).toBe("bye");
  expect(socialIntent("На добраніч")).toBe("night");
  expect(socialIntent("Дякую")).toBe("thanks");
});
it("rotates local lines and describes only the actual operation", () => {
  const p = createPresence();
  expect(new Set([p.line("hello"), p.line("hello"), p.line("hello")]).size).toBe(3);
  expect(p.line("archive")).toContain("розмовах");
  expect(p.line("report")).toContain("каналів");
  expect(p.line("think")).toContain("хвильку");
});
it("skips quick replies, limits repeats, and cancels stopped or stale cues", async () => {
  vi.useFakeTimers();
  try {
    const p = createPresence();
    const heard: string[] = [];
    const say = (line: string, end: () => void) => { heard.push(line); end(); };
    const quick = p.wait("think", () => true, say);
    vi.advanceTimersByTime(1200);
    await quick.ready();
    vi.advanceTimersByTime(2000);
    expect(heard.length).toBe(0);
    const slow = p.wait("archive", () => true, say);
    vi.advanceTimersByTime(1800);
    await slow.ready();
    expect(heard.length).toBe(1);
    p.wait("think", () => true, say);
    vi.advanceTimersByTime(1800);
    expect(heard.length).toBe(1);
    vi.advanceTimersByTime(14200);
    p.wait("report", () => true, say).cancel();
    p.wait("report", () => false, say);
    vi.advanceTimersByTime(5000);
    expect(heard.length).toBe(1);
    p.wait("report", () => true, say);
    vi.advanceTimersByTime(2000);
    expect(heard.length).toBe(2);
  } finally { vi.useRealTimers(); }
});
it("releases a missing speech completion callback without a second cue", async () => {
  vi.useFakeTimers();
  try {
    let count = 0;
    const waiting = createPresence().wait("think", () => true, () => { count++; });
    vi.advanceTimersByTime(1800);
    const ready = waiting.ready();
    vi.advanceTimersByTime(4100);
    await ready;
    expect(count).toBe(1);
  } finally { vi.useRealTimers(); }
});

it("lets a slow three-second cue finish before speaking the reply", async () => {
  vi.useFakeTimers();
  try {
    let released = false;
    const cue = createPresence().wait("report", () => true, (_, done) => { setTimeout(done, 3000); });
    vi.advanceTimersByTime(1800);
    const ready = cue.ready()!.then(() => { released = true; });
    vi.advanceTimersByTime(2999);
    await Promise.resolve();
    expect(released).toBe(false);
    vi.advanceTimersByTime(1);
    await ready;
    expect(released).toBe(true);
  } finally { vi.useRealTimers(); }
});
