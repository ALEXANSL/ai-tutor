import { expect, it } from "vitest";
import { cleanAudioArgs, concatList, parseDuration, segmentArgs } from "./video-args";

it("builds a still-image segment of an exact length", () => {
  const args = segmentArgs("/t/s0.png", "/t/a0.wav", "/t/v0.mp4", 7.904);
  expect(args).not.toContain("-shortest");
  expect(args).toContain("stillimage");
  expect(args.join(" ")).toContain("-t 7.90");
  expect(args.at(-1)).toBe("/t/v0.mp4");
});
it("shortens long silences and adds a short pause after the narration", () => {
  const args = cleanAudioArgs("/t/a0.mp3", "/t/a0.wav").join(" ");
  expect(args).toContain("silenceremove=");
  expect(args).toContain("stop_periods=-1");
  expect(args).toContain("apad=pad_dur=0.35");
  expect(args.endsWith("/t/a0.wav")).toBe(true);
});
it("reads the duration ffmpeg prints", () => {
  expect(parseDuration("  Duration: 00:01:07.90, start: 0.000000")).toBeCloseTo(67.9);
  expect(parseDuration("no duration")).toBeNull();
});
it("writes a concat list with escaped quotes", () => {
  expect(concatList(["/t/v0.mp4", "/t/it's.mp4"])).toBe("file '/t/v0.mp4'\nfile '/t/it'\\''s.mp4'\n");
});
