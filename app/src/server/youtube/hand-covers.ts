import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setThumbnail, youtubeAccessToken } from "./client";
import { ADULT_CHANNEL_ID } from "@/lib/adult-channel";
import { currentGrade, getYouTubeSettings, openToken, updateYouTubeSettings, type YouTubeChannelKind } from "./settings";
import { lessonThumbnail } from "./thumbnail";

/**
 * D-261 (Alex 2026-12-27 «ТАК, працюй»): videos YouTube shows a lot and people rarely open (statistics
 * 29.11–27.12: 0.5–0.9 % of impressions). Their covers named the topic; these ask one question the video
 * answers, over one clear picture of it. The pictures (no text inside, generated once) are in assets/covers;
 * the words are drawn by code. Raise `rev` to set a cover again.
 */
export interface HandCover { videoId: string; channel: YouTubeChannelKind; file: string; words: string; subject: string | null; chip?: string; focusY: number; rev: number }
export const HAND_COVERS: readonly HandCover[] = [
  { videoId: "o3HoTZ6D5PY", channel: "adult", file: "module5.jpg", words: "Вечеря з одного помідора?", subject: null, chip: "Модуль 5 · ChatGPT", focusY: 0.6, rev: 1 },
  { videoId: "TIIWAgQnBf0", channel: "adult", file: "module4.jpg", words: "Шафа не зачиняється?", subject: null, chip: "Модуль 4 · ChatGPT", focusY: 0.6, rev: 1 },
  { videoId: "A5NGK35Njps", channel: "adult", file: "module3.jpg", words: "20 вкладок і жодного рішення?", subject: null, chip: "Модуль 3 · ChatGPT", focusY: 0.4, rev: 1 },
  { videoId: "Fk3EMpnZZAA", channel: "kids", file: "vlog.jpg", words: "Як зняти свій влог?", subject: "Інформатика", focusY: 0.6, rev: 1 },
  { videoId: "qonJgMw7c0M", channel: "kids", file: "donkey.jpg", words: "Чи може ослик мріяти?", subject: "Українська література", focusY: 0.1, rev: 1 },
  { videoId: "C0tZN6Tdq6s", channel: "kids", file: "lily.jpg", words: "Чому королівна мовчить?", subject: "Українська література", focusY: 0.7, rev: 1 },
];
const mark = (c: HandCover) => `${c.videoId}@${c.rev}`;

export async function drawHandCover(cover: HandCover, grade: number | null) {
  const picture = await readFile(join(process.cwd(), "assets/covers", cover.file));
  return lessonThumbnail({ title: cover.words, words: cover.words, subject: cover.subject, grade, chip: cover.chip, adult: cover.channel === "adult", picture, left: 200, focusY: cover.focusY });
}

/** The cover written for this video by hand, or null: the keeper must not draw the ordinary one over it. */
export async function handCoverOf(videoId: string, grade: number | null) {
  const cover = HAND_COVERS.find(c => c.videoId === videoId);
  return cover ? drawHandCover(cover, grade) : null;
}

/** Sets the covers of one channel that are not on YouTube yet. One refusal does not stop the others; it is tried again the next day. */
export async function setHandCovers(family: string, kind: YouTubeChannelKind) {
  const settings = await getYouTubeSettings(family, kind);
  if (!settings || (kind === "adult" && settings.channelId !== ADULT_CHANNEL_ID)) return 0;
  const done = new Set(settings.handCovers ?? []);
  const due = HAND_COVERS.filter(c => c.channel === kind && !done.has(mark(c)));
  const refresh = due.length ? openToken(settings.token) : null;
  if (!refresh) return 0;
  const access = await youtubeAccessToken(refresh);
  const grade = kind === "kids" ? await currentGrade(family) : null;
  let set = 0;
  for (const cover of due) {
    try {
      await setThumbnail(access, cover.videoId, await drawHandCover(cover, grade));
      done.add(mark(cover));
      set++;
    } catch (error) { console.error(`hand cover failed for ${cover.videoId}: ${(error as Error).message}`); }
  }
  if (set) await updateYouTubeSettings(family, { handCovers: [...done] }, kind);
  console.log(`hand covers ${kind}: ${set} of ${due.length} set`);
  return set;
}
