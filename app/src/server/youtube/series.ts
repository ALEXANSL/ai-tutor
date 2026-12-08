import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { SCENARIO_SERIES, setEpisodeVideo } from "@/server/scenarios/service";
import { generatedIllustration, loadDeckImage } from "@/server/decks/visuals";
import type { ScenarioSeries } from "@/lib/scenario-studio";
import { matchSeriesVideos, seriesCoverChip, seriesPlaylistDescription, seriesVideoDescription, seriesVideoTitle, type SeriesRef, type SeriesVideo } from "@/lib/youtube-series";
import { addToPlaylist, createPlaylist, describePlaylist, playlistItems, updateVideoSnippet, setThumbnail, setVideoPrivacy, YouTubeError, type ChannelVideo } from "./client";
import { lessonThumbnail } from "./thumbnail";
import { COVER_VERSION } from "./covers";
import { getYouTubeSettings, updateYouTubeSettings, type YouTubeSettings } from "./settings";

/** The parent's «Майстерня сценаріїв» series that may have videos on the channel. */
export async function channelSeries(family: string): Promise<SeriesRef[]> {
  const { data } = await forFamily(family).select("jobs", "id,payload").eq("type", SCENARIO_SERIES).returns<{ id: string; payload: ScenarioSeries }[]>();
  return (data ?? []).filter(r => r.payload?.episodes?.length).map(r => ({
    id: r.id, title: r.payload.request.title.trim(), idea: r.payload.request.idea, kind: r.payload.request.kind, audience: r.payload.request.audience,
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
  const published = new Set(settings.seriesPublished ?? []);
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
      // Alex 2026-12-08: «готові і завантажені… нехай будуть»: an episode he uploaded as private or
      // unlisted goes out with the channel's privacy, once (if he hides one again, it stays hidden).
      // A scheduled one (publishAt) is left to its schedule.
      if (video.status.privacyStatus !== settings.privacy && !video.status.publishAt && !published.has(videoId)
        && await attempt("публікація серії", video.snippet.title, () => setVideoPrivacy(access, videoId, settings.privacy, fetch, s.audience === "kids"))) {
        video.status.privacyStatus = settings.privacy;
      }
      if (video.status.privacyStatus === settings.privacy) published.add(videoId);
      // The child's «Відеотека» lists an episode by its link: fill it in when only the title matched.
      if (s.audience === "kids" && !s.episodes[f.index]?.videoUrl && video.status.privacyStatus !== "private") {
        const url = `https://youtu.be/${videoId}`;
        if (await attempt("посилання серії у Відеотеці", video.snippet.title, async () => { await setEpisodeVideo(family, s.id, f.index, url); })) s.episodes[f.index]!.videoUrl = url;
      }
      if (covered < 4 && Date.now() < deadline + 60_000 && await seriesCover(family, access, s, f.index, videoId)) covered++;
    }
  }
  await updateYouTubeSettings(family, { series: slots, seriesPublished: [...published].slice(-500) });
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
