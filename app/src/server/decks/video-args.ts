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
