import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import ffmpegPath from "ffmpeg-static";
import { expect, it, vi } from "vitest";
import { slideStarts } from "@/server/youtube-growth/timeline/mp4";
import { concatList, segmentArgs } from "./video-args";
import { subscribeBanner } from "./subscribe-banner";

vi.mock("server-only", () => ({}));

/** The real encoder: the banner shows only in its seconds, and neither the length nor the slides' starts change. */
it("D-260: shows the banner for a few seconds without moving the slides", async () => {
  const ffmpeg = ffmpegPath as unknown as string | null;
  if (!ffmpeg || !existsSync(ffmpeg)) return;
  const dir = mkdtempSync(`${tmpdir()}/banner-`), f = (n: string) => `${dir}/${n}`;
  const run = (args: string[]) => { const r = spawnSync(ffmpeg, ["-loglevel", "error", "-y", ...args]); expect(r.stderr.toString()).toBe(""); return r; };
  writeFileSync(f("b.png"), await subscribeBanner());
  run(["-f", "lavfi", "-i", "color=c=blue:s=1280x720:d=1", "-frames:v", "1", f("s.png")]);
  run(["-f", "lavfi", "-i", "sine=f=300:d=12", "-ar", "44100", "-ac", "2", f("a.wav")]);
  run(segmentArgs(f("s.png"), f("a.wav"), f("plain.mp4"), 12));
  run(segmentArgs(f("s.png"), f("a.wav"), f("banner.mp4"), 12, { file: f("b.png"), from: 5.5, seconds: 6 }));
  writeFileSync(f("list.txt"), concatList([f("plain.mp4"), f("banner.mp4"), f("plain.mp4")]));
  run(["-f", "concat", "-safe", "0", "-i", f("list.txt"), "-c", "copy", f("all.mp4")]);
  // Red of the button at its centre: only while the banner is on.
  const red = (t: number) => run(["-ss", String(t), "-i", f("all.mp4"), "-frames:v", "1", "-vf", "crop=4:4:950:596,format=rgb24", "-f", "rawvideo", "-"]).stdout[0]!;
  expect(red(16)).toBeLessThan(60);
  expect(red(19)).toBeGreaterThan(150);
  expect(red(24.5)).toBeLessThan(60);
  const timeline = slideStarts(readFileSync(f("all.mp4")), 3);
  expect(timeline).not.toBeNull();
  expect(JSON.stringify(timeline)).toMatch(/12.*24/);
}, 60_000);
