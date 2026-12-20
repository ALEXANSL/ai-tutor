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

it("D-176: re-encodes the brand intro like the slides and glues it in front without drift", async () => {
  const { introArgs, SEGMENT_TIMESCALE, INTRO_MAX_SECONDS } = await import("./video-args");
  const silent = introArgs("/t/in.mov", "/t/intro.mp4", false).join(" ");
  expect(silent).toContain("anullsrc"); expect(silent).toContain(`-video_track_timescale ${SEGMENT_TIMESCALE}`); expect(silent).toContain(`-t ${INTRO_MAX_SECONDS}`);
  expect(introArgs("/t/in.mp4", "/t/intro.mp4", true).join(" ")).toContain("[0:a]aresample=44100");

  // With the real ffmpeg (bundled in node_modules): picture and sound of the joined file end together.
  const { existsSync, mkdtempSync, writeFileSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const ffmpeg = (await import("ffmpeg-static")).default as unknown as string | null;
  if (!ffmpeg || !existsSync(ffmpeg)) return;
  const dir = mkdtempSync(`${tmpdir()}/intro-`), f = (n: string) => `${dir}/${n}`;
  const run = (args: string[]) => spawnSync(ffmpeg, args, { encoding: "utf8" });
  run(["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1080x1920:r=30:d=8", "-c:v", "libx264", f("clip.mp4")]);
  run(["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:s=1280x720:d=1", "-frames:v", "1", f("slide.png")]);
  run(["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=300:d=4", "-ar", "44100", "-ac", "2", f("a.wav")]);
  run(segmentArgs(f("slide.png"), f("a.wav"), f("seg.mp4"), 4));
  run(introArgs(f("clip.mp4"), f("intro.mp4"), false));
  writeFileSync(f("list.txt"), concatList([f("intro.mp4"), f("seg.mp4"), f("seg.mp4")]));
  run(["-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", f("list.txt"), "-c", "copy", f("joined.mp4")]);
  const end = (stream: string) => {
    const t = /time=(\d+):(\d+):([\d.]+)(?![\s\S]*time=)/.exec(run(["-i", f("joined.mp4"), "-map", stream, "-f", "null", "-"]).stderr);
    return t ? Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]) : NaN;
  };
  expect(end("0:v")).toBeCloseTo(14, 0);
  expect(Math.abs(end("0:v") - end("0:a"))).toBeLessThan(0.2);
}, 60_000);

it("D-211: Short parts (voiced slide and silent end card) join into one vertical video of the right length", async () => {
  const { shortSegmentArgs } = await import("./video-args");
  expect(shortSegmentArgs("/t/f.png", null, "/t/e.mp4", 2.5, 15).join(" ")).toContain("anullsrc");
  const { existsSync, mkdtempSync, writeFileSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const ffmpeg = (await import("ffmpeg-static")).default as unknown as string | null;
  if (!ffmpeg || !existsSync(ffmpeg)) return;
  const dir = mkdtempSync(`${tmpdir()}/short-`), f = (n: string) => `${dir}/${n}`;
  const run = (args: string[]) => spawnSync(ffmpeg, args, { encoding: "utf8" });
  run(["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:s=1080x1920:d=1", "-frames:v", "1", f("frame.png")]);
  run(["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", f("voice.mp3")]);
  run(["-loglevel", "error", "-y", ...cleanAudioArgs(f("voice.mp3"), f("voice.wav")).slice(3)]);
  expect(run(shortSegmentArgs(f("frame.png"), f("voice.wav"), f("p0.mp4"), 3.35, 15)).status).toBe(0);
  expect(run(shortSegmentArgs(f("frame.png"), null, f("p1.mp4"), 2.5, 15)).status).toBe(0);
  writeFileSync(f("list.txt"), concatList([f("p0.mp4"), f("p1.mp4")]));
  expect(run(["-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", f("list.txt"), "-c", "copy", f("out.mp4")]).status).toBe(0);
  const probe = run(["-hide_banner", "-i", f("out.mp4")]).stderr;
  expect(parseDuration(probe)).toBeGreaterThan(5.6);
  expect(parseDuration(probe)).toBeLessThan(6.2);
  expect(probe).toMatch(/1080x1920/);
  expect(probe).toMatch(/Audio: aac/);
});

it("D-245: finds long quiet runs by loudness, keeps short gaps and clicks, and cuts each to a breath", async () => {
  const { quietThreshold, quietPauses, pauseCuts, cutSeconds, parseLevels, parseMeanVolume, cutPausesArgs, LONG_PAUSE_SECONDS } = await import("./video-args");
  expect(quietThreshold(-22)).toBe(-40);
  expect(quietThreshold(-5)).toBe(-30);
  expect(quietThreshold(-40)).toBe(-50);
  expect(quietThreshold(null)).toBe(-50);
  expect(parseMeanVolume("[Parsed_volumedetect_0 @ 0x1] mean_volume: -23.4 dB")).toBe(-23.4);
  expect(parseLevels("lavfi.astats.Overall.RMS_level=-20.5\nlavfi.astats.Overall.RMS_level=-inf\n")).toEqual([-20.5, -120]);
  const speech = Array(40).fill(-20), gap = (n: number) => Array(n).fill(-48);
  // A 0.5 s gap between sentences stays; a 10 s gap with one click inside is one pause.
  const levels = [...speech, ...gap(10), ...speech, ...gap(100), -25, ...gap(99), ...speech];
  const pauses = quietPauses(levels, -40);
  expect(pauses).toHaveLength(1);
  expect(pauses[0]!.end - pauses[0]!.start).toBeCloseTo(10, 1);
  expect(quietPauses([...speech, ...gap(Math.round(LONG_PAUSE_SECONDS / 0.05) - 1), ...speech], -40)).toEqual([]);
  const total = levels.length * 0.05, cuts = pauseCuts(pauses, total);
  expect(cutSeconds(cuts)).toBeCloseTo(9.5, 1);
  // A pause running to the end of the file is cut to the end.
  expect(pauseCuts([{ start: 5, end: total }], total)[0]!.end).toBe(total);
  expect(cutPausesArgs("/t/a.wav", "/t/b.wav", cuts).join(" ")).toContain("aselect='not(between(t,");

  // With the real ffmpeg: a voice-like tone, 8 s of quiet hiss (louder than the −50 dB first pass), tone.
  const { existsSync, mkdtempSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const ffmpeg = (await import("ffmpeg-static")).default as unknown as string | null;
  if (!ffmpeg || !existsSync(ffmpeg)) return;
  const { cleanAudioArgs, levelsArgs, parseDuration, volumeArgs } = await import("./video-args");
  const dir = mkdtempSync(`${tmpdir()}/pause-`), f = (n: string) => `${dir}/${n}`;
  const err = (args: string[]) => spawnSync(ffmpeg, args, { encoding: "utf8" }).stderr;
  err(["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=4", "-f", "lavfi", "-i", "anoisesrc=d=8:c=pink:a=0.025:r=44100", "-f", "lavfi", "-i", "sine=f=330:d=4",
    "-filter_complex", "[0:a]volume=2.5[a];[2:a]volume=2.5[c];[a][1:a][c]concat=n=3:v=0:a=1", "-ar", "44100", f("in.mp3")]);
  err(cleanAudioArgs(f("in.mp3"), f("a.wav")));
  const length = parseDuration(err(["-hide_banner", "-i", f("a.wav")]))!;
  expect(length).toBeGreaterThan(15); // the first pass leaves the hiss
  const found = pauseCuts(quietPauses(parseLevels(err(levelsArgs(f("a.wav")))), quietThreshold(parseMeanVolume(err(volumeArgs(f("a.wav")))))), length);
  expect(cutSeconds(found)).toBeGreaterThan(7);
  err(cutPausesArgs(f("a.wav"), f("b.wav"), found));
  expect(parseDuration(err(["-hide_banner", "-i", f("b.wav")]))!).toBeLessThan(length - 7);
});
