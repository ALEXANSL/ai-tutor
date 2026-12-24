import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ffmpegPath from "ffmpeg-static";
import { concatList, introArgs, segmentArgs } from "@/server/decks/video-args";
import { slideStarts } from "./mp4";

// The real render arguments, on made-up slides: 3 s, 7.3 s, 130 s (longer than one encoder interval), 4.6 s.
const LENGTHS = [3, 7.3, 130, 4.6];
let dir: string, plain: Uint8Array, opened: Uint8Array;
const ffmpeg = (...args: string[]) => execFileSync(ffmpegPath as unknown as string, args, { stdio: "ignore" });
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "growth-mp4-"));
  const f = (name: string) => join(dir, name);
  const files = LENGTHS.map((seconds, i) => {
    ffmpeg("-y", "-f", "lavfi", "-i", `color=c=${["red", "green", "blue", "gray"][i]}:s=320x180`, "-frames:v", "1", f(`${i}.png`));
    ffmpeg("-y", "-f", "lavfi", "-i", "sine=frequency=300", "-t", String(seconds), "-ar", "44100", "-ac", "2", f(`${i}.wav`));
    ffmpeg(...segmentArgs(f(`${i}.png`), f(`${i}.wav`), f(`${i}.mp4`), seconds)); return f(`${i}.mp4`);
  });
  ffmpeg("-y", "-f", "lavfi", "-i", "testsrc=s=320x180:r=25", "-t", "2.6", f("source.mp4")); ffmpeg(...introArgs(f("source.mp4"), f("intro.mp4"), false));
  const join_ = (name: string, list: string[]) => {
    // As the app does it: parts of three slides first, then the parts together.
    writeFileSync(f("list.txt"), concatList(list)); ffmpeg("-y", "-f", "concat", "-safe", "0", "-i", f("list.txt"), "-c", "copy", "-movflags", "+faststart", f(name)); return f(name);
  };
  const parts = [join_("p0.mp4", files.slice(0, 3)), join_("p1.mp4", files.slice(3))];
  plain = readFileSync(join_("plain.mp4", parts)); opened = readFileSync(join_("opened.mp4", [f("intro.mp4"), ...parts]));
}, 120_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const near = (got: number[], want: number[]) => { expect(got).toHaveLength(want.length); got.forEach((g, i) => expect(Math.abs(g - want[i]!), `slide ${i + 1}: ${g} for ${want[i]}`).toBeLessThan(0.3)); };

describe("slide starts from the finished video (T19, Q16)", () => {
  it("finds every slide, also after the encoder's own key frames", () => {
    const t = slideStarts(plain, 4)!;
    near(t.starts, [0, 3, 10.3, 140.3]); near([t.duration], [144.9]);
  });
  it("skips the channel's opening clip", () => near(slideStarts(opened, 4)!.starts, [2.6, 5.6, 12.9, 142.9]));
  it("needs only the head of the file", () => {
    const head = plain.slice(0, plain.length - 1000);
    expect(slideStarts(head, 4)).not.toBeNull();
  });
  it("says nothing when the count differs or the file is not ours", () => {
    expect(slideStarts(plain, 5)).toBeNull(); expect(slideStarts(plain, 3)).toBeNull();
    expect(slideStarts(plain.slice(0, 200), 4)).toBeNull(); expect(slideStarts(new Uint8Array(40), 1)).toBeNull(); expect(slideStarts(new Uint8Array(), 1)).toBeNull();
  });
});
