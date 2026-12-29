// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { playOnline, voiceParts } from "./onlineVoice";
import { createMotion } from "./speechMotion";

const made: Sound[] = [];
class Sound {
  onplaying?: (() => void) | null; onended?: (() => void) | null; onerror?: (() => void) | null;
  pause = vi.fn();
  constructor() { made.push(this); }
  play() { this.onplaying?.(); return Promise.resolve(); }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 5));
const fetcher = vi.fn(async () => new Response("звук", { headers: { "content-type": "audio/mpeg" } }));
beforeEach(() => {
  made.length = 0;
  fetcher.mockClear();
  vi.stubGlobal("Audio", Sound);
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:demo", revokeObjectURL: vi.fn() }));
});
afterEach(() => { vi.unstubAllGlobals(); });

it("sends the first sentence alone and never a line over the limit", () => {
  expect(voiceParts(["Так.", "Друге.", "Третє."])).toEqual(["Так.", "Друге. Третє."]);
  const long = "слово ".repeat(200).trim();
  expect(voiceParts([long]).every(part => part.length <= 400)).toBe(true);
  expect(voiceParts([long]).join(" ")).toBe(long);
});

it("plays the parts in order, then reports the end once", async () => {
  const speaking = vi.fn(), drained = vi.fn();
  playOnline(["Перше речення.", "Друге речення."], createMotion(), speaking, drained);
  await settle();
  expect(made).toHaveLength(1);
  expect(speaking).toHaveBeenLastCalledWith(true);
  made[0]!.onended!();
  await settle();
  expect(drained).not.toHaveBeenCalled();
  made[1]!.onended!();
  await settle();
  expect(drained).toHaveBeenCalledExactlyOnceWith(true);
  expect(speaking).toHaveBeenLastCalledWith(false);
});

it("asks for a repeated short line only once", async () => {
  for (const n of [0, 1]) {
    playOnline(["Повтор вітання."], createMotion(), vi.fn(), vi.fn());
    await settle();
    made[n]!.onended!();
    await settle();
  }
  expect(fetcher).toHaveBeenCalledOnce();
});

it("stops silently, and reports a refusal instead of hanging", async () => {
  const drained = vi.fn();
  const track = playOnline(["Стоп посеред фрази."], createMotion(), vi.fn(), drained);
  await settle();
  track.dispose();
  await settle();
  expect(made[0]!.pause).toHaveBeenCalled();
  expect(drained).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(new Response(null, { status: 402 }));
  playOnline(["Відмова за межею."], createMotion(), vi.fn(), drained);
  await settle();
  expect(drained).toHaveBeenCalledExactlyOnceWith(false);
});
