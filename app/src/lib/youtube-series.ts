/**
 * D-171 (Alex 2026-12-08: «зараз я генерую наші мультики про міфи народів світу… 10 серій»):
 * videos of a «Майстерня сценаріїв» series (made in Pictory by hand, uploaded to the channel)
 * get their own playlist in episode order, a title with the series name and the episode number,
 * a description from the episode, and a cover. Pure functions, unit-tested.
 */
import { FAMILY_STORY, titleKey, withChannelFooter } from "./youtube-metadata";

export interface SeriesEpisodeRef { title: string; logline: string; videoUrl?: string }
export interface SeriesRef { id: string; title: string; idea: string; kind: "explainer" | "cartoon"; audience: "kids" | "adults"; episodes: SeriesEpisodeRef[] }
export interface SeriesVideo { seriesId: string; index: number }

/** The YouTube video id in a pasted link (youtu.be/…, watch?v=…, shorts/…), or null. */
export function youtubeId(url: string | undefined) {
  if (!url) return null;
  const m = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})(?![\w-])/.exec(url);
  return m ? m[1]! : null;
}

/** Which uploaded videos are episodes: by the pasted link first, else by the episode title in the video title. */
export function matchSeriesVideos(series: SeriesRef[], videos: { id: string; snippet: { title: string } }[]) {
  const found = new Map<string, SeriesVideo>();
  const taken = new Set<string>();
  for (const s of series) s.episodes.forEach((e, index) => {
    const id = youtubeId(e.videoUrl);
    if (id && videos.some(v => v.id === id) && !taken.has(id)) { found.set(id, { seriesId: s.id, index }); taken.add(id); }
  });
  for (const s of series) s.episodes.forEach((e, index) => {
    if ([...found.values()].some(f => f.seriesId === s.id && f.index === index)) return;
    const key = titleKey(e.title);
    if (key.split(" ").length < 2) return;
    const video = videos.find(v => !taken.has(v.id) && ` ${titleKey(v.snippet.title)} `.includes(` ${key} `));
    if (video) { found.set(video.id, { seriesId: s.id, index }); taken.add(video.id); }
  });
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
