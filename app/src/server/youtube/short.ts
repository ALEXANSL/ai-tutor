import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { isAdultDeck, isEnglishDeck, type NarratedDeck } from "@/lib/narrated-deck";
import { ADULT_CHANNEL_ID, ADULT_CHANNEL_URL } from "@/lib/adult-channel";
import { moduleTags } from "@/lib/course-youtube";
import { shortPath } from "./short-store";
import {
  cleanHook, fallbackPick, shortsThisWeek, withShortUpload, SHORT_WEEKLY_CAP, shortCandidates, shortDescription, adultShortDescription, adultShortDelayMs, moduleCall, publicLessonName, shortTitle, validPick, SHORT_END_SECONDS, SHORT_FPS, SHORT_H,
  SHORT_HARD_LIMIT_SECONDS, SHORT_W, type DeckShort, type DeckShortYouTube,
} from "@/lib/youtube-short";
import { FEEDBACK_EMAIL, prettySubject, videoTags } from "@/lib/youtube-metadata";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { deckPromptSection, seededRoute } from "@/server/decks/team";
import { ownerRules } from "@/server/quality/rules";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { dailyUploads, uploadWaitMs, waitNote, withUpload } from "@/lib/youtube-pacing";
import { createServiceClient } from "@/server/supabase/clients";
import { signedAudioUrl } from "@/server/audiobooks/storage";
import { audioHash } from "@/server/audiobooks/text";
import { getDeck, pdfPath, updateDeck } from "@/server/decks/store";
import { cleanNarration, ffmpegBinary, VIDEO_BUCKET } from "@/server/decks/video";
import { concatList, shortSegmentArgs } from "@/server/decks/video-args";
import { mascotPng } from "@/server/decks/mascot";
import { subscribeButton } from "@/server/decks/subscribe-banner";
import { subscribeWords } from "@/lib/subscribe-call";
import { DESCRIPTION_ROLE } from "./describe";
import { quotaWaitText, uploadVideo, YouTubeError, youtubeAccessToken } from "./client";
import { newsUploadWaiting } from "@/server/news/store";
import { currentGrade, getYouTubeSettings, openToken, updateYouTubeSettings } from "./settings";
import { fitTitle, fonts, outlined, roundRect, thumbColor } from "./thumbnail";

/**
 * D-211 (Alex 2026-12-17): a vertical Short cut from a finished lesson, made on the parent's
 * button and uploaded only after the parent watched it in the app. Steps of the lesson's own
 * deck job (`presentation.prepare`): planning (one short AI call, ~$0.01) → rendering (the
 * queue function that has ffmpeg; slide pictures from the lesson's PDF, the lesson's recorded
 * voice; no new voice, no generated video) → ready (preview) → upload on «Опублікувати».
 * Any failure here stays on the Short and never touches the lesson itself.
 */
const run = promisify(execFile);
const ROUTE = {
  primary: { provider: "openai" as const, model: "gpt-5.4" },
  fallback: { provider: "anthropic" as const, model: "claude-opus-5-5" },
  maxTokens: 1500,
};
const pickSchema = z.object({ worthy: z.boolean(), reason: z.string(), slides: z.array(z.number().int()), hook: z.string() });

/** Saves onto the same Short only: after «Інший фрагмент» or «Прибрати» an older step changes nothing. */
async function saveShort(family: string, id: string, patch: Partial<DeckShort>, at: string) {
  const fresh = await getDeck(family, id);
  if (!fresh?.short || fresh.short.at !== at) return;
  await updateDeck(family, id, fresh, { short: { ...fresh.short, ...patch } });
}

/** D-239: an adult course module's Short goes to @AI-TUTOR-EDU, a lesson's to the children's channel. */
const channelOf = (deck: NarratedDeck) => isAdultDeck(deck) ? "adult" as const : "kids" as const;

async function subjectName(family: string, subjectId: string) {
  const { data } = await forFamily(family).select("subjects", "name_uk,kind").eq("id", subjectId).maybeSingle<{ name_uk: string; kind?: string | null }>();
  return { name: data?.name_uk?.trim() || null, course: data?.kind === "course" };
}

function slideHeadings(deck: NarratedDeck) {
  const plan = deck.generated?.plan?.slides ?? [];
  return deck.slides.map((s, i) => ({ narration: s.narration, heading: plan[i]?.heading ?? "", cover: plan[i]?.cover }));
}

async function planShort(family: string, id: string, deck: NarratedDeck) {
  const short = deck.short!;
  // D-240 (Alex 2026-12-19, the first course Short drew most of the channel's views): every adult course module gets a Short.
  const everyModule = isAdultDeck(deck);
  // D-214: a Short the team makes by itself counts toward the week's limit (the first ones picked from the channel do not).
  if (short.auto && !short.backfill && !everyModule) {
    const settings = await getYouTubeSettings(family, channelOf(deck));
    const done = shortsThisWeek(settings?.shortUploads);
    if (done >= SHORT_WEEKLY_CAP) {
      await saveShort(family, id, { state: "skipped", reason: `Цього тижня на каналі вже ${done} шортси (не більше ${SHORT_WEEKLY_CAP} на тиждень).` }, short.at);
      return;
    }
  }
  const candidates = shortCandidates(slideHeadings(deck));
  const { name: subject } = await subjectName(family, deck.subjectId);
  let slides: number[] | null = null;
  let hook = "";
  try {
    const route = await seededRoute(family, DESCRIPTION_ROLE, ROUTE, 60_000);
    const answer = await callStructured(DESCRIPTION_ROLE, {
      system: `${deckPromptSection("youtube_short")}\n\n${await ownerRules(family, ["youtube"])}`,
      prompt: JSON.stringify({
        title: deck.title, subject, tried: short.tried ?? [],
        // D-214: the team decides itself whether this lesson deserves a Short; the parent's button always gets one.
        mode: short.auto && !everyModule ? "team" : "parent",
        ...(isAdultDeck(deck) ? { audience: "adult", language: isEnglishDeck(deck) ? "en" : "uk" } : {}),
        candidates: candidates.map(c => ({ index: c.index, heading: c.heading, narration: c.narration.slice(0, 1100), seconds: c.seconds })),
      }).slice(0, 60000),
      schema: pickSchema,
    }, { familyId: family, ref: { table: "jobs", id } }, { ...defaultRouterDeps, loadRoute: async () => route });
    const pick = pickSchema.parse(answer.result);
    if (short.auto && !everyModule && !pick.worthy) {
      await saveShort(family, id, { state: "skipped", reason: (pick.reason.trim() || "Команда не знайшла в уроці моменту, вартого окремого шортса.").slice(0, 300) }, short.at);
      return;
    }
    slides = validPick(pick.slides, candidates, short.tried);
    hook = pick.hook;
  } catch (error) {
    console.error(`short planner failed: ${(error as Error).message}`);
    // The team's own Short needs the team's judgement: without an answer it waits for «Спробувати ще раз».
    if (short.auto) throw new Error("ШІ не відповів, коли вибирав момент для шортса.");
  }
  slides ??= fallbackPick(candidates, short.tried);
  if (!slides) {
    await saveShort(family, id, short.auto ? { state: "skipped", reason: "У цьому уроці немає самостійного фрагмента на 15–70 секунд." }
      : { state: "error", error: "У цьому уроці не знайшлося нового фрагмента на 15–70 секунд для шортса." }, short.at);
    return;
  }
  const first = candidates.find(c => c.index === slides![0])!;
  const clean = cleanHook(hook, first.heading || deck.title);
  await saveShort(family, id, { state: "rendering", slides, hook: clean, title: shortTitle(clean), error: undefined }, short.at);
  return { requeue: true as const, resetAttempts: true };
}

/** The lesson's slides `indexes` as PNG pictures, rendered from its own PDF. */
async function slidePictures(family: string, id: string, deck: NarratedDeck, indexes: number[], width: number) {
  const file = await createServiceClient().storage.from("course_assets").download(pdfPath(family, id));
  if (file.error || !file.data) throw new Error("Не вдалося прочитати слайди уроку.");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.data.arrayBuffer()), disableFontFace: true,
    standardFontDataUrl: join(process.cwd(), "node_modules/pdfjs-dist/standard_fonts") + "/" });
  try {
    const doc = await task.promise;
    if (doc.numPages !== deck.slides.length) throw new Error("Кількість слайдів не збігається з озвученням.");
    const out: Buffer[] = [];
    for (const index of indexes) {
      const page = await doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: context as unknown as CanvasRenderingContext2D, viewport }).promise;
      out.push(await canvas.encode("png"));
      page.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}

/**
 * One vertical frame: the subject's colour, a yellow chip, the hook in big outlined letters at the
 * top, the lesson's slide in the middle, «Повний урок — на каналі» and Вогник below. Words and the
 * slide stay out of the bottom fifth and the right edge where YouTube draws its buttons.
 */
export async function drawShortFrame(input: { subject: string | null; grade: number | null; hook: string; slide?: Buffer; end?: boolean; adult?: boolean; en?: boolean; module?: string }) {
  fonts();
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  // D-239: adult course Shorts in the EDU channel's deep blue, not a school subject colour.
  const color = input.adult ? "#1E4FA8" : thumbColor(input.subject);
  // D-261: a course Short names its module; the closing card also names the topic.
  const call = moduleCall(input.module ?? "", input.en);
  const more = input.adult ? (input.end ? call.end : call.line) : "Повний урок — на каналі";
  const words = subscribeWords({ ...(input.adult ? { audience: "adult" as const } : {}), ...(input.en ? { language: "en" as const } : {}) });
  const brand = input.adult ? "-TUTOR EDU" : "-TUTOR";
  const canvas = createCanvas(SHORT_W, SHORT_H);
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, 0, SHORT_H);
  bg.addColorStop(0, color); bg.addColorStop(1, "#1F1B2E");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SHORT_W, SHORT_H);

  const chip = (input.adult ? `${input.en ? "Course" : "Курс"}${input.subject ? ` · ${input.subject.split(/[:—|]/u)[0]!.trim()}` : ""}`.slice(0, 34)
    : `${input.subject ? prettySubject(input.subject) : "Урок"}${input.grade ? ` · ${input.grade} клас` : ""}`).toUpperCase();
  ctx.font = "40px Nunito";
  const cw = ctx.measureText(chip).width + 64;
  roundRect(ctx, (SHORT_W - cw) / 2, 150, cw, 76, 38);
  ctx.fillStyle = "#FFD43B"; ctx.fill();
  ctx.fillStyle = "#2B2A28"; ctx.textBaseline = "middle"; ctx.textAlign = "center";
  ctx.fillText(chip, SHORT_W / 2, 190);

  const text = input.end ? more : input.hook;
  const box = input.end ? { y: 560, h: 420 } : { y: 270, h: 380 };
  const fit = fitTitle(ctx, text, 940, box.h, [92, 84, 76, 68, 60, 54]);
  ctx.font = `${fit.size}px Unbounded`;
  ctx.textBaseline = "top"; ctx.textAlign = "center";
  const top = box.y + Math.max(0, (box.h - fit.lines.length * fit.lineHeight) / 2);
  fit.lines.forEach((line, i) => outlined(ctx, line, SHORT_W / 2, top + i * fit.lineHeight, i === 0 ? "#FFFFFF" : "#FFF3B0", fit.size));

  if (input.slide && !input.end) {
    const img = await loadImage(input.slide);
    const w = 1000, h = Math.round(img.height * (w / img.width)), x = 40, y = 690;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
    roundRect(ctx, x - 8, y - 8, w + 16, h + 16, 30);
    ctx.fillStyle = "#FFFFFF"; ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, x, y, w, h, 24); ctx.clip();
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    const mascot = await loadImage(await mascotPng("joy", 300));
    ctx.drawImage(mascot, 50, y + h + 50, 170, 170);
    ctx.font = "44px Nunito";
    outlined(ctx, more, 240, y + h + 125, "#FFFFFF", 44);
    // D-260: YouTube already writes the channel's name on a Short, so this line asks to subscribe.
    const width = subscribeButton(ctx, words.button, -2000, -2000, 76);
    subscribeButton(ctx, words.button, 240 + width / 2, y + h + 190, 76);
  } else {
    const mascot = await loadImage(await mascotPng("wink", 700));
    ctx.drawImage(mascot, (SHORT_W - 440) / 2, 1130, 440, 440);
    subscribeButton(ctx, words.button, SHORT_W / 2, 1050, 116);
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.font = "64px Unbounded";
    const ai = ctx.measureText("AI").width, rest = ctx.measureText(brand).width;
    ctx.textAlign = "left";
    outlined(ctx, "AI", (SHORT_W - ai - rest) / 2, 1600, "#FFD43B", 64);
    outlined(ctx, brand, (SHORT_W - ai - rest) / 2 + ai, 1600, "#FFFFFF", 64);
  }
  return canvas.encode("png");
}

async function renderShort(family: string, id: string, deck: NarratedDeck) {
  const short = deck.short!;
  const ffmpeg = ffmpegBinary();
  if (!ffmpeg) throw new Error("Сервер збірки відео не має відеокодера.");
  const subject = (await subjectName(family, deck.subjectId));
  const grade = subject.course || deck.generated?.standaloneCourse ? null : await currentGrade(family);
  const dir = await mkdtemp(join(tmpdir(), "deck-short-"));
  try {
    const pictures = await slidePictures(family, id, deck, short.slides, 1400);
    const parts: string[] = [];
    let total = 0;
    for (const [n, index] of short.slides.entries()) {
      const slide = deck.slides[index];
      if (!slide?.narration) throw new Error(`Слайд ${index + 1} без озвучки.`);
      const frame = join(dir, `f${n}.png`), sound = join(dir, `a${n}.mp3`), clean = join(dir, `a${n}.wav`), part = join(dir, `p${n}.mp4`);
      await writeFile(frame, await drawShortFrame({ subject: subject.name, grade, hook: short.hook, slide: pictures[n], adult: isAdultDeck(deck), en: isEnglishDeck(deck), module: deck.title }));
      const audio = await fetch(await signedAudioUrl(family, id, audioHash(slide.narration)), { signal: AbortSignal.timeout(20_000) });
      if (!audio.ok) throw new Error(`Не вдалося прочитати озвучку слайда ${index + 1}. Спершу натисніть «Переозвучити» в уроці.`);
      await writeFile(sound, Buffer.from(await audio.arrayBuffer()));
      // D-245: the same cleaning as the lesson video, so a Short never keeps a long quiet gap.
      const cleaned = await cleanNarration(ffmpeg, sound, clean.replace(/\.wav$/, ""));
      const length = cleaned.seconds;
      total += length;
      await run(ffmpeg, shortSegmentArgs(frame, cleaned.file, part, length, SHORT_FPS), { timeout: 60_000 });
      parts.push(part);
    }
    const endFrame = join(dir, "end.png"), endPart = join(dir, "end.mp4");
    await writeFile(endFrame, await drawShortFrame({ subject: subject.name, grade, hook: short.hook, end: true, adult: isAdultDeck(deck), en: isEnglishDeck(deck), module: deck.title }));
    await run(ffmpeg, shortSegmentArgs(endFrame, null, endPart, SHORT_END_SECONDS, SHORT_FPS), { timeout: 30_000 });
    parts.push(endPart);
    total += SHORT_END_SECONDS;
    if (total > SHORT_HARD_LIMIT_SECONDS) throw new Error("Фрагмент задовгий для шортса. Натисніть «Інший фрагмент».");
    const list = join(dir, "list.txt"), output = join(dir, "short.mp4");
    await writeFile(list, concatList(parts));
    await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", output], { timeout: 40_000 });
    const bytes = await readFile(output);
    const saved = await createServiceClient().storage.from(VIDEO_BUCKET).upload(shortPath(family, id), bytes, { contentType: "video/mp4", upsert: true });
    if (saved.error) throw new Error("Не вдалося зберегти шортс.");
    return { bytes: bytes.length, seconds: Math.round(total) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const QUOTA_RETRY_SECONDS = 3 * 3600;
const RETRY_SECONDS = 10 * 60;

async function publishShort(family: string, id: string, deck: NarratedDeck) {
  const short = deck.short!;
  const y: DeckShortYouTube = short.youtube ?? { state: "pending" };
  try {
    const kind = channelOf(deck);
    const adult = kind === "adult";
    const settings = await getYouTubeSettings(family, kind);
    // D-239: an adult module's Short goes only to @AI-TUTOR-EDU, never to a channel connected by mistake.
    if (!settings || (adult && settings.channelId !== ADULT_CHANNEL_ID)) throw new YouTubeError("YouTube is not connected", "not_configured");
    const refresh = openToken(settings.token);
    if (!refresh) throw new YouTubeError("YouTube token cannot be read", "revoked");
    // Alex 2026-12-21: a news issue waiting for the channel's upload limit goes first; adult Shorts wait for it.
    if (adult && await newsUploadWaiting(family)) {
      await saveShort(family, id, { youtube: { ...y, state: "pending", error: "Чекає, поки на канал вийде випуск новин." } }, short.at);
      return { requeue: true as const, delaySeconds: 3600 };
    }
    // D-214: a Short spends the same daily YouTube upload units as a lesson, so it waits in the same queue.
    const cap = dailyUploads(settings.dailyUploads);
    // D-261: course Shorts one a day (a parent's own button is not held back: it asked for this one now).
    const pace = adult && short.auto ? adultShortDelayMs(settings.shortUploads, await getFamilyTimezone(forFamily(family))) : 0;
    if (pace > 0) {
      await saveShort(family, id, { youtube: { ...y, state: "pending", error: "Чекає своєї черги: шортси курсу виходять по одному на день, увечері." } }, short.at);
      return { requeue: true as const, delaySeconds: Math.ceil(pace / 1000) };
    }
    const wait = uploadWaitMs(settings.uploads, Date.now(), cap);
    if (wait > 0) {
      await saveShort(family, id, { youtube: { ...y, state: "pending", error: waitNote(wait, await getFamilyTimezone(forFamily(family)), Date.now(), cap).replace("нових уроків", "нових відео") } }, short.at);
      return { requeue: true as const, delaySeconds: Math.ceil(wait / 1000) };
    }
    const access = await youtubeAccessToken(refresh);
    const file = await createServiceClient().storage.from(VIDEO_BUCKET).download(shortPath(family, id));
    if (file.error || !file.data) throw new Error("Не вдалося прочитати шортс.");
    const subject = await subjectName(family, deck.subjectId);
    const grade = subject.course || deck.generated?.standaloneCourse ? null : await currentGrade(family);
    const lessonVideoId = deck.youtube?.state === "ready" ? deck.youtube.videoId : undefined;
    const en = isEnglishDeck(deck);
    const uploaded = await uploadVideo(access, new Uint8Array(await file.data.arrayBuffer()), adult ? {
      title: short.title,
      description: adultShortDescription({ hook: short.hook, module: deck.title, course: subject.name ?? "", moduleVideoId: lessonVideoId, channelUrl: ADULT_CHANNEL_URL, feedback: FEEDBACK_EMAIL, en }),
      tags: [...moduleTags(deck.title, subject.name ?? "", en), "shorts", short.hook].slice(0, 30),
      privacy: settings.privacy,
      // Not made for kids: comments open, the adult channel's own audience.
      forKids: false,
      language: en ? "en" : "uk",
      aiCourse: true,
    } : {
      title: short.title,
      description: shortDescription({ hook: short.hook, lessonTitle: deck.title, subject: subject.name, grade, lessonVideoId,
        channelUrl: settings.channelHandle ? `https://www.youtube.com/${settings.channelHandle.startsWith("@") ? "" : "@"}${settings.channelHandle}` : null }),
      tags: videoTags(publicLessonName(deck.title) || short.hook, subject.name, grade, ["shorts", short.hook]),
      privacy: settings.privacy,
    });
    const fresh = await getYouTubeSettings(family, kind);
    await updateYouTubeSettings(family, {
      shorts: [...(fresh?.shorts ?? []), uploaded.videoId].slice(-500),
      uploads: withUpload(fresh?.uploads),
      ...(short.backfill && !adult ? {} : { shortUploads: withShortUpload(fresh?.shortUploads) }),
    }, kind);
    await saveShort(family, id, { youtube: { state: "ready", videoId: uploaded.videoId, at: new Date().toISOString() } }, short.at);
  } catch (error) {
    console.error(`short upload failed: ${(error as Error).message}`);
    const failures = (y.failures ?? 0) + 1;
    const e = error instanceof YouTubeError ? error : null;
    if (e?.code === "quota" && failures <= 8) {
      await saveShort(family, id, { youtube: { ...y, state: "pending", failures, error: quotaWaitText(error) } }, short.at);
      return { requeue: true as const, delaySeconds: QUOTA_RETRY_SECONDS };
    }
    if (!(e?.code === "revoked" || e?.code === "not_configured") && failures <= 3 && !(error as Error).message.startsWith("Не викладено")) {
      await saveShort(family, id, { youtube: { ...y, state: "pending", failures, error: "Не вдалося викласти. Автоматична спроба через 10 хвилин." } }, short.at);
      return { requeue: true as const, delaySeconds: RETRY_SECONDS };
    }
    const why = e?.code === "revoked" || e?.code === "not_configured" ? "YouTube відключено або дозвіл відкликано. Підключіть канал знову в Налаштуваннях." : (error as Error).message;
    await saveShort(family, id, { youtube: { ...y, state: "error", failures, error: `Шортс не викладено. ${why}`.slice(0, 300) } }, short.at);
  }
}

/** True when the deck job has Short work to do. */
export function shortWork(deck: NarratedDeck | undefined) {
  const s = deck?.short;
  return !!s && deck!.state === "ready" && (s.state === "planning" || s.state === "rendering" || (s.state === "ready" && s.youtube?.state === "pending"));
}

/** One step of the Short inside the lesson's deck job. Never throws: a failure stays on the Short. */
export async function shortStep(family: string, id: string, deck: NarratedDeck, targeted: boolean) {
  const short = deck.short!;
  try {
    if (short.state === "planning") return await planShort(family, id, deck);
    if (short.state === "rendering") {
      // Only the dedicated queue function bundles ffmpeg and canvas.
      if (!targeted) return { requeue: true as const, delaySeconds: 10 };
      const result = await renderShort(family, id, deck);
      // D-214 (Alex: «шортси будуть викладатись разом із уроком»): a ready Short goes to the channel at once.
      const upload = await getYouTubeSettings(family, channelOf(deck)).then(s => !!s, () => false);
      await saveShort(family, id, { state: "ready", bytes: result.bytes, seconds: result.seconds, error: undefined, ...(upload ? { youtube: { state: "pending", failures: 0 } } : {}) }, short.at);
      return upload ? { requeue: true as const, resetAttempts: true } : undefined;
    }
    if (short.state === "ready" && short.youtube?.state === "pending") return await publishShort(family, id, deck);
  } catch (error) {
    console.error(`short step failed: ${(error as Error).message}`);
    await saveShort(family, id, { state: "error", error: (error as Error).message.slice(0, 300) }, short.at).catch(() => undefined);
  }
}
