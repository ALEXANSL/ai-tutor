import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { SCENARIO_SERIES, setEpisodeVideo } from "@/server/scenarios/service";
import { generatedIllustration, loadDeckImage } from "@/server/decks/visuals";
import type { ScenarioSeries } from "@/lib/scenario-studio";
import { matchSeriesVideos, youtubeId, seriesCoverChip, seriesPlaylistDescription, seriesVideoDescription, seriesVideoTitle, type SeriesRef, type SeriesVideo } from "@/lib/youtube-series";
import { addToPlaylist, createPlaylist, describePlaylist, myPlaylists, playlistItems, updateVideoSnippet, setThumbnail, YouTubeError, type ChannelVideo } from "./client";
import { lessonThumbnail } from "./thumbnail";
import { COVER_VERSION } from "./covers";
import { getYouTubeSettings, updateYouTubeSettings, type YouTubeSettings } from "./settings";

/**
 * Alex 2026-12-15 («серію про сонячну систему потрібно об'єднати в список відтворення»): right after an episode
 * goes up, the series gets its public playlist (found by the remembered id or the series name, else made once)
 * and every episode already on YouTube is in it, in episode order — not only at the night tidy-up.
 * `onYouTube` is episode index -> video id. Returns the playlist id.
 */
export async function syncSeriesPlaylist(access: string, family: string, series: SeriesRef, onYouTube: Map<number, string>) {
  if (!onYouTube.size) return null;
  const settings = await getYouTubeSettings(family);
  if (!settings) return null;
  const playlists = await myPlaylists(access);
  const remembered = settings.series?.[series.id];
  let playlistId = remembered && playlists.some(p => p.id === remembered) ? remembered
    : playlists.find(p => p.title.trim().toLowerCase() === series.title.toLowerCase())?.id;
  if (!playlistId) {
    playlistId = await createPlaylist(access, series.title, "public");
    await describePlaylist(access, playlistId, series.title, seriesPlaylistDescription(series));
  }
  if (remembered !== playlistId) await updateYouTubeSettings(family, { series: { ...((await getYouTubeSettings(family))?.series ?? {}), [series.id]: playlistId } });
  // What is in the list now, as episode numbers in their current order (other videos stay where they are).
  const indexOf = new Map([...onYouTube].map(([index, videoId]) => [videoId, index]));
  const order = (await playlistItems(access, playlistId)).map(i => indexOf.get(i.videoId) ?? -1);
  for (const [index, videoId] of [...onYouTube].sort((a, b) => a[0] - b[0])) {
    if (order.includes(index)) continue;
    // Right after the last earlier episode already in the list (or first, if there is none).
    let position = 0;
    order.forEach((at, i) => { if (at >= 0 && at < index) position = i + 1; });
    await addToPlaylist(access, playlistId, videoId, fetch, position);
    order.splice(position, 0, index);
  }
  return playlistId;
}

/** Episodes whose link points at a stuck upload lose that link (their file, if any, can go up again). Returns how many. */
export async function unlinkBrokenEpisodes(family: string, series: SeriesRef[], broken: ReadonlySet<string>) {
  let n = 0;
  for (const s of series) for (const [index, e] of s.episodes.entries()) {
    const id = youtubeId(e.videoUrl);
    if (!id || !broken.has(id)) continue;
    await setEpisodeVideo(family, s.id, index, null);
    e.videoUrl = undefined;
    n++;
  }
  return n;
}

/** The parent's «Майстерня сценаріїв» series that may have videos on the channel. */
export async function channelSeries(family: string): Promise<SeriesRef[]> {
  const { data } = await forFamily(family).select("jobs", "id,payload").eq("type", SCENARIO_SERIES).returns<{ id: string; payload: ScenarioSeries }[]>();
  return (data ?? []).filter(r => r.payload?.episodes?.length).map(r => ({
    id: r.id, title: r.payload.request.title.trim(), kind: r.payload.request.kind, audience: r.payload.request.audience,
    episodes: r.payload.episodes.map(e => ({ title: e.title, logline: e.logline, videoUrl: e.videoUrl })),
  }));
}

export const findSeriesVideos = (series: SeriesRef[], uploads: ChannelVideo[], lessonIds?: ReadonlySet<string>) => matchSeriesVideos(series, uploads, lessonIds);

/**
 * D-171: each series with videos on the channel gets its own public playlist (episodes in order),
 * episode titles «Назва | Серія, серія N», a description from the episode and, once, a cover
 * (an AI picture of the episode in the series' look, ~$0.04, cached). Nothing is deleted.
 */
export async function tidySeries(access: string, family: string, settings: YouTubeSettings, series: SeriesRef[], found: Map<string, SeriesVideo>,
  uploads: ChannelVideo[], playlists: { id: string; title: string; description?: string }[], attempt: (what: string, title: string, step: () => Promise<void>) => Promise<boolean>, deadline: number) {
  const slots = { ...settings.series };
  let covered = 0;
  for (const s of series) {
    const mine = [...found.entries()].filter(([, f]) => f.seriesId === s.id).sort((a, b) => a[1].index - b[1].index);
    if (!mine.length) continue;
    // The playlist: remembered, found by the series name, or made once (public, its description).
    let playlistId = slots[s.id] && playlists.some(p => p.id === slots[s.id]) ? slots[s.id]! : playlists.find(p => p.title.trim().toLowerCase() === s.title.toLowerCase())?.id;
    if (!playlistId) await attempt("плейлист серії", s.title, async () => { playlistId = await createPlaylist(access, s.title, "public"); });
    if (!playlistId) continue;
    slots[s.id] = playlistId;
    const about = seriesPlaylistDescription(s);
    const known = playlists.find(p => p.id === playlistId);
    if (known?.description !== about) await attempt("опис плейлиста серії", s.title, () => describePlaylist(access, playlistId!, s.title, about));
    const inList = new Set((await playlistItems(access, playlistId).catch(() => [])).map(i => i.videoId));
    for (const [videoId, f] of mine) {
      const video = uploads.find(v => v.id === videoId)!;
      if (!inList.has(videoId)) await attempt("серія в плейлист", video.snippet.title, async () => { await addToPlaylist(access, playlistId!, videoId); });
      const title = seriesVideoTitle(s, f.index);
      const description = seriesVideoDescription(s, f.index);
      if (video.snippet.title !== title || video.snippet.description !== description) {
        const snippet = { ...video.snippet, title, description, defaultLanguage: video.snippet.defaultLanguage ?? "uk", defaultAudioLanguage: video.snippet.defaultAudioLanguage ?? "uk" };
        if (await attempt("назва й опис серії", video.snippet.title, () => updateVideoSnippet(access, video, snippet))) video.snippet = snippet;
      }
      // Privacy is never changed here (review of PR #292): a hand-uploaded private video stays private.
      // The child's «Відеотека» lists an episode by its link: fill it in when only the title matched, and replace
      // a Pictory link or a link to another (hidden) video — 2026-12-09, Alex uploaded the myths by hand.
      if (s.audience === "kids" && youtubeId(s.episodes[f.index]?.videoUrl) !== videoId && video.status.privacyStatus !== "private") {
        const url = `https://youtu.be/${videoId}`;
        if (await attempt("посилання серії у Відеотеці", video.snippet.title, async () => { await setEpisodeVideo(family, s.id, f.index, url); })) s.episodes[f.index]!.videoUrl = url;
      }
      if (covered < 4 && Date.now() < deadline + 60_000 && await seriesCover(family, access, s, f.index, videoId)) covered++;
    }
  }
  await updateYouTubeSettings(family, { series: slots });
  return covered;
}

async function seriesCover(family: string, access: string, s: SeriesRef, index: number, videoId: string) {
  const settings = await getYouTubeSettings(family).catch(() => null);
  if (!settings || settings.covers?.blocked) return false;
  if (settings.covers?.version === COVER_VERSION && settings.covers.done.includes(videoId)) return false;
  try {
    const episode = s.episodes[index]!;
    const scene = `${episode.title}. ${episode.logline}. Яскрава мультяшна сцена для дітей, головний герой крупним планом.`;
    const visual = await generatedIllustration(family, s.id, s.title, scene).catch(() => undefined);
    const picture = visual?.path ? await loadDeckImage(visual.path).catch(() => undefined) : undefined;
    const jpeg = await lessonThumbnail({ title: episode.title, subject: s.title, grade: null, picture, chip: seriesCoverChip(s, index) });
    await setThumbnail(access, videoId, jpeg);
    const fresh = await getYouTubeSettings(family);
    const covers = fresh?.covers?.version === COVER_VERSION ? fresh.covers : { version: COVER_VERSION, done: [] };
    await updateYouTubeSettings(family, { covers: { ...covers, done: [...new Set([...covers.done, videoId])].slice(-1000) } });
    return true;
  } catch (error) {
    console.error(`series cover failed for ${videoId}: ${(error as Error).message}`);
    if (error instanceof YouTubeError && error.status === 403) {
      const fresh = await getYouTubeSettings(family);
      await updateYouTubeSettings(family, { covers: { version: COVER_VERSION, done: [], ...fresh?.covers, blocked: "YouTube дозволяє власні обкладинки лише підтвердженим каналам: підтвердьте канал на youtube.com/verify." } });
    }
    return false;
  }
}
