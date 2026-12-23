/**
 * D-171 (Alex 2026-12-08: «зараз я генерую наші мультики про міфи народів світу… 10 серій»):
 * videos of a «Майстерня сценаріїв» series (made in Pictory by hand, uploaded to the channel)
 * get their own playlist in episode order, a title with the series name and the episode number,
 * a description from the episode, and a cover. Pure functions, unit-tested.
 */
import { FAMILY_STORY, similarTitles, titleKey, withChannelFooter } from "./youtube-metadata";

export interface SeriesEpisodeRef { title: string; logline: string; videoUrl?: string }
export interface SeriesRef { id: string; title: string; kind: "explainer" | "cartoon"; audience: "kids" | "adults"; episodes: SeriesEpisodeRef[] }
export interface SeriesVideo { seriesId: string; index: number }

/** The YouTube video id in a pasted link (youtu.be/…, watch?v=…, shorts/…), or null. */
export function youtubeId(url: string | undefined) {
  if (!url) return null;
  const m = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})(?![\w-])/.exec(url);
  return m ? m[1]! : null;
}

/** "Серія 3", "серія 3", "Episode 3", "#3", "3. …" in a hand-uploaded video title, or null. */
export function episodeNumber(title: string) {
  const m = /(?:сері[яії]|епізод|episode|ep\.?|частина|№|#)\s*(\d{1,2})(?!\d)/iu.exec(title) ?? /^\s*(\d{1,2})\s*[.)\-–:]\s*\S/u.exec(title);
  return m ? Number(m[1]) : null;
}

const words = (text: string) => new Set(text.toLowerCase().replace(/[’ʼ'`]/g, "").split(/[^\p{L}\d]+/u).filter(w => w.length >= 4).map(w => w.slice(0, 4)));
const sharesWord = (a: string, b: string) => { const x = words(a); return [...words(b)].some(w => x.has(w)); };
/** "Прометей дарує вогонь" ≈ "Прометей дарував вогонь людям": most words of the shorter title, by their first letters. */
export function episodeLike(episode: string, video: string) {
  const x = words(episode), y = words(video.replace(/\s+\|\s+[^|]*$/u, ""));
  const shared = [...x].filter(w => y.has(w)).length;
  const short = Math.min(x.size, y.size);
  return short > 0 && shared >= Math.min(2, short) && shared / short >= 0.6;
}

/**
 * Which uploaded videos are episodes: by the pasted link; else the episode title inside the video
 * title; else (only among videos that are not lessons, `lessonIds`) a title that says almost the
 * same, or the series name with "серія N" — Alex uploads the cartoons by hand with his own titles.
 */
export function matchSeriesVideos(series: SeriesRef[], videos: { id: string; snippet: { title: string } }[], lessonIds: ReadonlySet<string> = new Set()) {
  const found = new Map<string, SeriesVideo>();
  const taken = new Set<string>();
  const has = (s: SeriesRef, index: number) => [...found.values()].some(f => f.seriesId === s.id && f.index === index);
  const take = (id: string, seriesId: string, index: number) => { found.set(id, { seriesId, index }); taken.add(id); };
  for (const s of series) s.episodes.forEach((e, index) => {
    const id = youtubeId(e.videoUrl);
    if (id && videos.some(v => v.id === id) && !taken.has(id)) take(id, s.id, index);
  });
  for (const s of series) s.episodes.forEach((e, index) => {
    if (has(s, index)) return;
    const key = titleKey(e.title);
    if (key.split(" ").length < 2) return;
    const video = videos.find(v => !taken.has(v.id) && ` ${titleKey(v.snippet.title)} `.includes(` ${key} `));
    if (video) take(video.id, s.id, index);
  });
  const free = () => videos.filter(v => !taken.has(v.id) && !lessonIds.has(v.id));
  for (const s of series) s.episodes.forEach((e, index) => {
    if (has(s, index)) return;
    const video = free().find(v => similarTitles(e.title, v.snippet.title) || episodeLike(e.title, v.snippet.title));
    if (video) take(video.id, s.id, index);
  });
  for (const s of series) for (const video of free()) {
    const n = episodeNumber(video.snippet.title);
    if (n && n <= s.episodes.length && !has(s, n - 1) && sharesWord(s.title, video.snippet.title)) take(video.id, s.id, n - 1);
  }
  return found;
}

/** «Прометей дарує вогонь | Міфи народів світу, серія 3» (shorter forms when over YouTube's 100 characters). */
export function seriesVideoTitle(series: SeriesRef, index: number) {
  const episode = series.episodes[index]!.title.replace(/\s+/g, " ").trim();
  for (const t of [`${episode} | ${series.title}, серія ${index + 1}`, `${episode} | ${series.title}`, episode]) if (t.length <= 100) return t;
  return episode.slice(0, 99);
}

export function seriesVideoDescription(series: SeriesRef, index: number) {
  const e = series.episodes[index]!;
  const what = series.kind === "cartoon" ? "Мультфільм" : "Пізнавальне відео";
  return withChannelFooter([
    e.logline.trim(),
    `${what} «${series.title}», серія ${index + 1} з ${series.episodes.length}. Усі серії по порядку — у плейлисті «${series.title}» на каналі.`,
    FAMILY_STORY,
  ].join("\n\n"));
}

/** Alex 2026-12-09 («що ось ця фраза робить в описі списку відтворення?»): public text is built only from the
 * series title and the episode titles — never from the parent's request/brief to the AI (it is a private prompt). */
export function seriesPlaylistDescription(series: SeriesRef) {
  const what = series.kind === "cartoon" ? "Мультфільми" : "Пізнавальні відео";
  const who = series.audience === "kids" ? " для дітей" : "";
  const list = series.episodes.map((e, i) => `${i + 1}. ${e.title.replace(/\s+/g, " ").trim()}`).join("\n");
  return [`${what}${who} «${series.title}» українською: усі серії по порядку.`, list, FAMILY_STORY].filter(Boolean).join("\n\n").slice(0, 4900);
}

/** Text on the cover: the episode title, short. */
export function seriesCoverChip(series: SeriesRef, index: number) {
  return `${series.kind === "cartoon" ? "Мультик" : "Відео"} · серія ${index + 1}`;
}

/** The picture on the cover: a cartoon scene only for a cartoon; an educational film gets a realistic one. */
export function seriesCoverScene(series: SeriesRef, index: number) {
  const e = series.episodes[index]!;
  return `${e.title}. ${e.logline}. ${series.kind === "cartoon"
    ? "Яскрава мультяшна сцена для дітей, головний герой крупним планом."
    : "Реалістична яскрава фотографічна сцена саме про цю тему, як кадр документального фільму, головний предмет або подія крупним планом."}`;
}

/** A YouTube link (watch, youtu.be, shorts…) — anything else pasted is a file to put on the channel. */
export const isYouTubeLink = (url: string | undefined) => !!youtubeId(url) && /(^|\.)(youtube\.com|youtu\.be)$/i.test(safeHost(url));
const safeHost = (url: string | undefined) => { try { return new URL(url ?? "").hostname; } catch { return ""; } };

/** What goes to YouTube for an episode: an uploaded file («file:<path>») first, else a pasted non-YouTube link;
 * null once the episode holds its YouTube link. */
export function episodeSource(e: { videoUrl?: string; file?: { path: string } }) {
  if (e.videoUrl && isYouTubeLink(e.videoUrl)) return null;
  if (e.file?.path) return `${FILE_SOURCE}${e.file.path}`;
  return e.videoUrl || null;
}
export const FILE_SOURCE = "file:";

/** Length of an MP4/MOV file in seconds, read from its «mvhd» box (null when it cannot be read).
 * Alex 2026-12-09: the first upload put a wrong video on the channel, so every file is measured before it goes up. */
export function mp4Seconds(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const find = (from: number, to: number, path: string[]): number | null => {
    let at = from;
    while (at + 8 <= to) {
      let size = view.getUint32(at);
      const name = String.fromCharCode(bytes[at + 4]!, bytes[at + 5]!, bytes[at + 6]!, bytes[at + 7]!);
      let head = 8;
      if (size === 1) { if (at + 16 > to) return null; size = Number(view.getBigUint64(at + 8)); head = 16; }
      else if (size === 0) size = to - at;
      if (size < head || at + size > to) return null;
      if (name === path[0]) return path.length === 1 ? at + head : find(at + head, at + size, path.slice(1));
      at += size;
    }
    return null;
  };
  const mvhd = find(0, bytes.length, ["moov", "mvhd"]);
  if (mvhd === null || mvhd + 32 > bytes.length) return null;
  const v1 = bytes[mvhd] === 1;
  const scale = view.getUint32(mvhd + (v1 ? 20 : 12));
  const length = v1 ? Number(view.getBigUint64(mvhd + 24)) : view.getUint32(mvhd + 16);
  return scale > 0 ? Math.round(length / scale) : null;
}

/** «2:01» for 121 seconds. */
export const clockOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Whether a downloaded file can be the finished episode: not a short preview or a stray clip.
 * The planned length is the series' «хвилини»; Pictory episodes are often shorter, so the floor is generous. */
export function episodeLengthProblem(seconds: number | null, plan: { minutes: number; minutesMax?: number }) {
  if (seconds === null) return "Не вдалося прочитати тривалість файлу, тож я його не виклав. У Pictory натисніть «Download» і вставте посилання на сам файл MP4.";
  const min = Math.max(45, plan.minutes * 60 * 0.3);
  const max = Math.max(plan.minutes, plan.minutesMax ?? plan.minutes) * 60 * 2.5 + 60;
  if (seconds < min) return `Файл триває лише ${clockOf(seconds)}: це схоже на уривок або прев’ю, а не на готову серію. Я його не виклав. У Pictory натисніть «Download» і вставте посилання на сам файл MP4.`;
  if (seconds > max) return `Файл триває ${clockOf(seconds)}: це набагато довше за заплановану серію. Я його не виклав. Перевірте, що посилання саме на цю серію.`;
  return null;
}

/** An MP4/MOV («ftyp» box) or WebM file, not an HTML error page. */
export function looksLikeVideo(bytes: Uint8Array) {
  if (bytes.length < 50_000) return false;
  const ftyp = String.fromCharCode(...bytes.slice(4, 8)) === "ftyp";
  const webm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  return ftyp || webm;
}
