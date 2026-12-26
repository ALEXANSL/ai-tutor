/** Pure ffmpeg argument builders for the deck video (ADR-049), unit-tested. */
export const VIDEO_WIDTH = 1280;
export const VIDEO_HEIGHT = 720;
/** Short silence after each slide so the next one does not start mid-breath. */
export const SLIDE_PAUSE_SECONDS = 0.35;
/**
 * Alex 2026-12-07 («величезні паузи між анонсами»): a voice sometimes leaves long silences at the
 * start, in the middle or at the end of a slide. Any silence longer than half a second becomes
 * about 0.7 s; ordinary pauses between sentences stay as they are.
 */
export const SILENCE_FILTER = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1"
  + ":stop_periods=-1:stop_duration=0.5:stop_threshold=-50dB:stop_silence=0.2:window=0.02";

/** The slide's narration without long silences, plus the short pause, as WAV. */
export function cleanAudioArgs(audio: string, output: string): string[] {
  return ["-hide_banner", "-loglevel", "error", "-y", "-i", audio,
    "-af", `${SILENCE_FILTER},apad=pad_dur=${SLIDE_PAUSE_SECONDS}`, "-ar", "44100", "-ac", "2", output];
}

/**
 * Alex 2026-12-20 («глухі паузи між слайдами, секунд по 10»): a TTS voice (OpenAI's gpt-4o-mini-tts
 * is known for it) can leave 10–60 s of near-silence that is not digital zero, only quiet hiss or
 * breath, so the fixed −50 dB filter above keeps it. The second pass measures the slide's own
 * loudness and treats anything this many dB below it, for longer than LONG_PAUSE_SECONDS, as a pause.
 */
/** D-245: raise to render the older lesson videos once more (server/decks/pause-recheck.ts). */
export const PAUSE_RECHECK_VERSION = 1;
export const QUIET_BELOW_MEAN_DB = 18;
export const LONG_PAUSE_SECONDS = 1.2;
/** What is left of a cut pause: a natural breath, half on each side. */
export const KEPT_PAUSE_SECONDS = 0.5;

/** `ffmpeg … volumedetect` of a file (prints mean_volume to stderr). */
export function volumeArgs(file: string): string[] {
  return ["-hide_banner", "-i", file, "-af", "volumedetect", "-f", "null", "-"];
}

/** The mean loudness in dB from volumedetect's log, or null (no sound at all reads "-inf"). */
export function parseMeanVolume(log: string): number | null {
  const m = /mean_volume:\s*(-?\d+(?:\.\d+)?) dB/.exec(log);
  return m ? Number(m[1]) : null;
}

/** The level under which sound counts as a pause: relative to the voice, never louder than −30 dB
 * (a whisper stays speech) and never quieter than −50 dB (the first filter already handles that). */
export function quietThreshold(meanDb: number | null): number {
  if (meanDb === null || !Number.isFinite(meanDb)) return -50;
  return Math.round(Math.min(-30, Math.max(-50, meanDb - QUIET_BELOW_MEAN_DB)));
}

/** Length of one loudness window, seconds (2205 samples at 44.1 kHz). */
export const LEVEL_WINDOW_SECONDS = 0.05;

/** The loudness (RMS) of every 50 ms of a 44.1 kHz file, printed to stderr. RMS, not peaks: quiet
 * hiss has single loud samples, so ffmpeg's peak-based silencedetect does not see it as a pause. */
export function levelsArgs(file: string): string[] {
  return ["-hide_banner", "-i", file, "-af",
    `asetnsamples=n=${Math.round(44100 * LEVEL_WINDOW_SECONDS)}:p=0,astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level`,
    "-f", "null", "-"];
}

/** The windows' RMS levels in dB in order; digital silence ("-inf") reads −120. */
export function parseLevels(log: string): number[] {
  return [...log.matchAll(/lavfi\.astats\.Overall\.RMS_level=(-?inf|-?\d+(?:\.\d+)?)/g)]
    .map(m => (m[1]!.endsWith("inf") ? -120 : Number(m[1])));
}

export type Pause = { start: number; end: number };

/** A click or breath inside a pause: up to this many louder windows (100 ms) do not end it. */
export const PAUSE_SPIKE_WINDOWS = 2;

/** Runs of windows quieter than `thresholdDb` that last at least LONG_PAUSE_SECONDS; a run may hold
 * a short spike, and starts and ends on quiet windows. */
export function quietPauses(levels: number[], thresholdDb: number, window = LEVEL_WINDOW_SECONDS): Pause[] {
  const pauses: Pause[] = [];
  let from = -1, lastQuiet = -1;
  const close = () => {
    if (from >= 0 && (lastQuiet + 1 - from) * window >= LONG_PAUSE_SECONDS) pauses.push({ start: from * window, end: (lastQuiet + 1) * window });
    from = -1;
  };
  levels.forEach((level, i) => {
    if (level < thresholdDb) {
      if (from < 0) from = i;
      lastQuiet = i;
    } else if (from >= 0 && i - lastQuiet > PAUSE_SPIKE_WINDOWS) close();
  });
  close();
  return pauses;
}

/** The parts of the pauses to drop: each keeps KEPT_PAUSE_SECONDS (a pause at the very start or end
 * keeps only its inner half, the slide gap is added separately). */
export function pauseCuts(pauses: Pause[], total: number): Pause[] {
  const half = KEPT_PAUSE_SECONDS / 2;
  return pauses.map(p => ({ start: p.start <= 0.05 ? 0 : p.start + half, end: p.end >= total - 0.05 ? total : p.end - half }))
    .filter(c => c.end - c.start > 0.05);
}

/** Seconds a set of cuts removes. */
export const cutSeconds = (cuts: Pause[]) => cuts.reduce((sum, c) => sum + (c.end - c.start), 0);

/** Re-writes the slide's WAV without the cut parts (sample-exact, no re-timing of the rest). */
export function cutPausesArgs(input: string, output: string, cuts: Pause[]): string[] {
  const drop = cuts.map(c => `between(t,${c.start.toFixed(3)},${c.end.toFixed(3)})`).join("+");
  return ["-hide_banner", "-loglevel", "error", "-y", "-i", input,
    "-af", `aselect='not(${drop})',asetpts=N/SR/TB`, "-ar", "44100", "-ac", "2", output];
}

/** Seconds from ffmpeg's "Duration: 00:00:07.90" line (printed by `ffmpeg -i file`), or null. */
export function parseDuration(log: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** One slide: a still image shown for exactly `seconds` (the cleaned narration), letterboxed to 16:9.
 * An exact length, not `-shortest`: a looped image can overrun the sound and leave silence. */
export function segmentArgs(image: string, audio: string, output: string, seconds: number, banner?: { file: string; from: number; seconds: number }): string[] {
  const slide = `scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:force_original_aspect_ratio=decrease,pad=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=white`;
  return [
    "-hide_banner", "-loglevel", "error", "-y",
    "-loop", "1", "-framerate", "2", "-i", image,
    "-i", audio,
    // D-260: the subscribe banner sits in the lower right corner for the last seconds of this slide. No
    // scene-cut key frames: the growth centre reads each slide's start from the video's key frames.
    ...(banner ? ["-loop", "1", "-framerate", "2", "-i", banner.file,
      "-filter_complex", `[0:v]${slide}[s];[s][2:v]overlay=W-w-24:H-h-56:enable='between(t,${banner.from},${banner.from + banner.seconds})',format=yuv420p[v]`,
      "-map", "[v]", "-map", "1:a", "-sc_threshold", "0"] : ["-vf", `${slide},format=yuv420p`]),
    "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-r", "2",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-t", seconds.toFixed(2), output,
  ];
}

/** ffmpeg concat-demuxer list; paths are our own temp files, quotes escaped anyway. */
export function concatList(paths: string[]): string {
  return paths.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") + "\n";
}

/** D-176: the channel's brand intro is cut to this length at most (Alex: 2–3 s, loud and bright). */
export const INTRO_MAX_SECONDS = 6;
export const INTRO_FPS = 25;
/** The video time scale ffmpeg gives the 2 fps slide segments (checked in video-args.test.ts). */
export const SEGMENT_TIMESCALE = 16384;

/**
 * D-176: the uploaded brand intro re-encoded like the slide segments (same size, codec, pixel
 * format and sound), so it is simply glued in front of the lesson. Silent sound is added when the
 * clip has none, otherwise the joined video would lose its sound track.
 */
export function introArgs(input: string, output: string, hasAudio: boolean): string[] {
  const video = `[0:v]scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:force_original_aspect_ratio=decrease,pad=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=white,fps=${INTRO_FPS},format=yuv420p[v]`;
  const audio = hasAudio ? "[0:a]aresample=44100,aformat=channel_layouts=stereo[a]" : "[1:a]aformat=channel_layouts=stereo[a]";
  return [
    "-hide_banner", "-loglevel", "error", "-y", "-i", input,
    ...(hasAudio ? [] : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]),
    "-filter_complex", `${video};${audio}`, "-map", "[v]", "-map", "[a]",
    // The slides' MP4 time scale (ffmpeg picks 16384 for 2 fps): the joined file keeps the first
    // part's scale, so a different one would make the slides drift away from their voice.
    "-c:v", "libx264", "-preset", "veryfast", "-r", String(INTRO_FPS), "-video_track_timescale", String(SEGMENT_TIMESCALE),
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-t", String(INTRO_MAX_SECONDS), "-shortest", output,
  ];
}

/**
 * D-211: one part of a vertical Short: a ready 1080×1920 frame (drawn by code) shown for exactly
 * `seconds`, with the slide's cleaned narration or, for the closing card, silence.
 */
export function shortSegmentArgs(image: string, audio: string | null, output: string, seconds: number, fps: number): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-y",
    "-loop", "1", "-framerate", String(fps), "-i", image,
    ...(audio ? ["-i", audio] : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"]),
    "-map", "0:v", "-map", "1:a",
    "-vf", "format=yuv420p",
    "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-r", String(fps),
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-t", seconds.toFixed(2), output,
  ];
}
