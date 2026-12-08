/**
 * D-171 (Alex 2026-12-08: «зараз я генерую наші мультики про міфи народів світу… 10 серій»):
 * videos of a «Майстерня сценаріїв» series (made in Pictory by hand, uploaded to the channel)
 * get their own playlist in episode order, a title with the series name and the episode number,
 * a description from the episode, and a cover. Pure functions, unit-tested.
 */
import { FAMILY_STORY, similarTitles, titleKey, withChannelFooter } from "./youtube-metadata";

export interface SeriesEpisodeRef { title: string; logline: string; videoUrl?: string }
export interface SeriesRef { id: string; title: string; idea: string; kind: "explainer" | "cartoon"; audience: "kids" | "adults"; episodes: SeriesEpisodeRef[] }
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

export function seriesPlaylistDescription(series: SeriesRef) {
  const what = series.kind === "cartoon" ? "Мультфільми" : "Пізнавальні відео";
  return [`${what} «${series.title}» українською: усі серії по порядку.`, series.idea.trim().slice(0, 600), FAMILY_STORY].filter(Boolean).join("\n\n");
}

/** Text on the cover: the episode title, short. */
export function seriesCoverChip(series: SeriesRef, index: number) {
  return `${series.kind === "cartoon" ? "Мультик" : "Відео"} · серія ${index + 1}`;
}
