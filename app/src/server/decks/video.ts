import "server-only";
import { downloadName } from "@/lib/download-name";
import { execFile } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { BANNER_SECONDS, bannerFrom, bannerSlide } from "@/lib/subscribe-call";
import { createServiceClient } from "@/server/supabase/clients";
import { signedAudioUrl } from "@/server/audiobooks/storage";
import { audioHash } from "@/server/audiobooks/text";
import { pdfPath } from "./store";
import { cleanAudioArgs, concatList, cutPausesArgs, cutSeconds, introArgs, parseDuration, levelsArgs, parseLevels, parseMeanVolume, pauseCuts, quietPauses, quietThreshold, segmentArgs, VIDEO_HEIGHT, VIDEO_WIDTH, volumeArgs } from "./video-args";
import { getYouTubeSettings } from "@/server/youtube/settings";

/**
 * Server-side MP4 of a narrated deck (ADR-049, rev. 2026-11-27): slide images
 * rendered from the deck's own PDF, sound from its cached narration, glued by
 * ffmpeg in a background job. No AI call and no paid service; the parent only
 * downloads the finished file.
 */
export const VIDEO_BUCKET = "video_lessons";
export const videoPath = (family: string, id: string) => `${family}/presentations/${id}/lesson.mp4`;

const run = promisify(execFile);

/** Absolute path of the bundled ffmpeg binary, or null where this function was deployed without it. */
export function ffmpegBinary(): string | null {
  const path = ffmpegPath as unknown as string | null;
  return path && existsSync(path) ? path : null;
}

export const VIDEO_SLIDES_PER_PART = 3;
export type VideoProgress = { runId: string; rendered: number };
const partPath = (family: string, id: string, runId: string, start: number) =>
  `${family}/presentations/${id}/parts/${runId}/${start}.mp4`;
const partStarts = (total: number) => Array.from({ length: Math.ceil(total / VIDEO_SLIDES_PER_PART) }, (_, index) => index * VIDEO_SLIDES_PER_PART);

async function concatenate(ffmpeg: string, dir: string, files: string[], fastStart = false) {
  const list = join(dir, "list.txt"), output = join(dir, "output.mp4");
  await writeFile(list, concatList(files));
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list,
    "-c", "copy", ...(fastStart ? ["-movflags", "+faststart"] : []), output], { timeout: 40_000 });
  return output;
}

async function renderPart(family: string, id: string, deck: NarratedDeck, start: number, end: number, ffmpeg: string, dir: string) {
  const file = await createServiceClient().storage.from("course_assets").download(pdfPath(family, id));
  if (file.error || !file.data) throw new Error("Не вдалося прочитати слайди презентації.");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const { createCanvas } = await import("@napi-rs/canvas").catch(() => { throw new VideoToolMissing(); });
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.data.arrayBuffer()), disableFontFace: true,
    standardFontDataUrl: join(process.cwd(), "node_modules/pdfjs-dist/standard_fonts") + "/" });
  try {
    const doc = await task.promise;
    if (doc.numPages !== deck.slides.length) throw new Error("Кількість слайдів не збігається з озвученням.");
    const segments: string[] = [];
    let trimmed = 0;
    const bannerAt = bannerSlide(deck.slides);
    for (let index = start; index < end; index++) {
      const page = await doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(VIDEO_WIDTH / base.width, VIDEO_HEIGHT / base.height) * 1.5 });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: context as unknown as CanvasRenderingContext2D, viewport }).promise;

      const image = join(dir, `s${index}.png`), sound = join(dir, `a${index}.mp3`), segment = join(dir, `v${index}.mp4`);
      await writeFile(image, await canvas.encode("png"));
      page.cleanup();
      const audio = await fetch(await signedAudioUrl(family, id, audioHash(deck.slides[index]!.narration)), { signal: AbortSignal.timeout(20_000) });
      if (!audio.ok) throw new Error(`Не вдалося прочитати озвучку слайда ${index + 1}.`);
      await writeFile(sound, Buffer.from(await audio.arrayBuffer()));
      const clean = await cleanNarration(ffmpeg, sound, join(dir, `a${index}`));
      if (clean.trimmed) {
        trimmed += clean.trimmed;
        console.warn(`deck video: long pause trimmed, deck ${id} slide ${index + 1}, ${clean.trimmed.toFixed(1)} s`);
      }
      const banner = index === bannerAt && bannerFrom(clean.seconds) > 0 ? await bannerFile(deck, dir, bannerFrom(clean.seconds)) : undefined;
      await run(ffmpeg, segmentArgs(image, clean.file, segment, clean.seconds, banner), { timeout: 35_000 });
      segments.push(segment);
    }
    return { file: await concatenate(ffmpeg, dir, segments), trimmed };
  } finally {
    await task.destroy();
  }
}

/** D-260: the subscribe banner's picture, or undefined (the lesson video is never stopped by it). */
async function bannerFile(deck: NarratedDeck, dir: string, from: number) {
  try {
    const { subscribeBanner } = await import("./subscribe-banner");
    const file = join(dir, "subscribe.png");
    await writeFile(file, await subscribeBanner(deck.generated?.course));
    return { file, from, seconds: BANNER_SECONDS };
  } catch (error) {
    console.error(`subscribe banner skipped: ${(error as Error).message}`);
    return undefined;
  }
}

/** D-176: the brand intro re-encoded to match the slides, or null (none uploaded, or it cannot be
 * read: the lesson video is never stopped by the intro). */
async function brandIntro(family: string, ffmpeg: string, dir: string): Promise<{ file: string; seconds: number } | null> {
  try {
    const path = (await getYouTubeSettings(family))?.intro?.path;
    if (!path) return null;
    const file = await createServiceClient().storage.from(VIDEO_BUCKET).download(path);
    if (file.error || !file.data) throw new Error("intro file missing");
    const source = join(dir, "intro-source"), output = join(dir, "intro.mp4");
    await writeFile(source, Buffer.from(await file.data.arrayBuffer()));
    const probe = await run(ffmpeg, ["-hide_banner", "-i", source], { timeout: 10_000 }).then(r => r.stderr, (e: { stderr?: string }) => e.stderr ?? "");
    await run(ffmpeg, introArgs(source, output, /Stream #\S+.*Audio:/.test(probe)), { timeout: 30_000 });
    const seconds = parseDuration(await run(ffmpeg, ["-hide_banner", "-i", output], { timeout: 10_000 }).then(r => r.stderr, (e: { stderr?: string }) => e.stderr ?? ""));
    return seconds ? { file: output, seconds } : null;
  } catch (error) {
    console.error(`brand intro skipped: ${(error as Error).message}`);
    return null;
  }
}

const stderrOf = (ffmpeg: string, args: string[]) => run(ffmpeg, args, { timeout: 20_000, maxBuffer: 8 * 1024 * 1024 })
  .then(r => r.stderr, (e: { stderr?: string }) => e.stderr ?? "");

/** Length of an audio file: `ffmpeg -i` prints it and exits with an error (no output named). */
export async function audioSeconds(ffmpeg: string, file: string) {
  const seconds = parseDuration(await stderrOf(ffmpeg, ["-hide_banner", "-i", file]));
  if (!seconds) throw new Error("Не вдалося визначити тривалість озвучки слайда.");
  return seconds;
}

/**
 * A slide's narration ready for the video: long digital silences shortened (SILENCE_FILTER), then any
 * pause that is only quiet hiss or breath, measured against this voice's own loudness, cut to a short
 * breath (D-245, Alex 2026-12-20 «глухі паузи секунд по 10»). Also used by the Shorts.
 * `base` is a path without extension; returns the WAV, its length and the seconds cut by pass two.
 */
export async function cleanNarration(ffmpeg: string, mp3: string, base: string) {
  const first = `${base}.wav`;
  await run(ffmpeg, cleanAudioArgs(mp3, first), { timeout: 20_000 });
  const seconds = await audioSeconds(ffmpeg, first);
  const threshold = quietThreshold(parseMeanVolume(await stderrOf(ffmpeg, volumeArgs(first))));
  const cuts = pauseCuts(quietPauses(parseLevels(await stderrOf(ffmpeg, levelsArgs(first))), threshold), seconds);
  if (!cuts.length) return { file: first, seconds, trimmed: 0 };
  const file = `${base}-cut.wav`;
  await run(ffmpeg, cutPausesArgs(first, file, cuts), { timeout: 20_000 });
  return { file, seconds: await audioSeconds(ffmpeg, file), trimmed: cutSeconds(cuts) };
}

/** One bounded job renders up to three slides, then the next job resumes from the saved part. */
export async function renderDeckVideoStep(family: string, id: string, deck: NarratedDeck, progress: VideoProgress): Promise<{ rendered: number; trimmed: number } | { bytes: number; paths: string[]; intro?: number }> {
  const ffmpeg = ffmpegBinary();
  if (!ffmpeg) throw new VideoToolMissing();
  const bucket = createServiceClient().storage.from(VIDEO_BUCKET);
  const dir = await mkdtemp(join(tmpdir(), "deck-video-"));
  try {
    if (progress.rendered < deck.slides.length) {
      const end = Math.min(progress.rendered + VIDEO_SLIDES_PER_PART, deck.slides.length);
      const { file, trimmed } = await renderPart(family, id, deck, progress.rendered, end, ffmpeg, dir);
      const saved = await bucket.upload(partPath(family, id, progress.runId, progress.rendered), await readFile(file), { contentType: "video/mp4", upsert: true });
      if (saved.error) throw new Error("Не вдалося зберегти частину відео.");
      return { rendered: end, trimmed };
    }
    const starts = partStarts(deck.slides.length);
    const paths = starts.map(start => partPath(family, id, progress.runId, start));
    const signed = await bucket.createSignedUrls(paths, 300);
    if (signed.error || !signed.data || signed.data.some(part => !part.signedUrl)) throw new Error("Не вдалося прочитати збережені частини відео.");
    const urls = new Map(signed.data.map(part => [part.path, part.signedUrl]));
    const transfers = await Promise.allSettled(paths.map(async (path, index) => {
      const url = urls.get(path);
      if (!url) throw new Error("Відсутня частина відео.");
      const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
      if (!response.ok || !response.body) throw new Error("Не вдалося завантажити частину відео.");
      const file = join(dir, `part${index}.mp4`);
      await pipeline(Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream), createWriteStream(file));
      return file;
    }));
    const files = transfers.map(transfer => {
      if (transfer.status === "rejected") throw transfer.reason;
      return transfer.value;
    });
    // D-176: the channel's brand intro (uploaded once in «Майстерня YouTube») opens every lesson.
    // D-203: it is the children's channel intro, so adult course modules go without it.
    const intro = deck.digest || deck.generated?.course?.audience === "adult" ? null : await brandIntro(family, ffmpeg, dir);
    const bytes = await readFile(await concatenate(ffmpeg, dir, intro ? [intro.file, ...files] : files, true));
    const saved = await bucket.upload(videoPath(family, id), bytes, { contentType: "video/mp4", upsert: true });
    if (saved.error) throw new Error(`Не вдалося зберегти MP4. Розмір файла: ${Math.ceil(bytes.length / 1048576)} МБ.`);
    return { bytes: bytes.length, paths, ...(intro ? { intro: Math.round(intro.seconds * 100) / 100 } : {}) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function cleanDeckVideoParts(paths: string[]) {
  const result = await createServiceClient().storage.from(VIDEO_BUCKET).remove(paths);
  if (result.error) console.warn("Could not clear deck video parts");
}

export async function signedVideoUrl(family: string, id: string, title: string, download = true) {
  const { data, error } = await createServiceClient().storage.from(VIDEO_BUCKET).createSignedUrl(videoPath(family, id), 3600, download ? { download: downloadName(title, "mp4", "videourok") } : undefined);
  if (error || !data) throw new Error("Відео недоступне.");
  return data.signedUrl;
}

/** This function was deployed without ffmpeg; the dedicated queue function will pick the job up. */
export class VideoToolMissing extends Error {
  constructor() { super("ffmpeg or canvas is not bundled in this function"); }
}
