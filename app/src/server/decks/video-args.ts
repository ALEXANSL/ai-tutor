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

/** Seconds from ffmpeg's "Duration: 00:00:07.90" line (printed by `ffmpeg -i file`), or null. */
export function parseDuration(log: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** One slide: a still image shown for exactly `seconds` (the cleaned narration), letterboxed to 16:9.
 * An exact length, not `-shortest`: a looped image can overrun the sound and leave silence. */
export function segmentArgs(image: string, audio: string, output: string, seconds: number): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-y",
    "-loop", "1", "-framerate", "2", "-i", image,
    "-i", audio,
    "-vf", `scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:force_original_aspect_ratio=decrease,pad=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=white,format=yuv420p`,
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
