import "server-only";
import { after } from "next/server";
import { claimEpisodeUpload, listSeries, setEpisodeYouTube } from "@/server/scenarios/service";
import type { ScenarioSeries } from "@/lib/scenario-studio";
import { episodeLengthProblem, episodeSource, FILE_SOURCE, isYouTubeLink, youtubeId, looksLikeVideo, mp4Seconds, seriesVideoDescription, seriesVideoTitle, type SeriesRef } from "@/lib/youtube-series";
import { uploadVideo, YouTubeError, youtubeAccessToken } from "./client";
import { syncSeriesPlaylist } from "./series";
import { rangeSource, sourceSeconds, type VideoSource } from "./video-source";
import { getYouTubeSettings, openToken, type YouTubeSettings } from "./settings";
import { createServiceClient } from "@/server/supabase/clients";
import { VIDEO_BUCKET } from "@/server/decks/video";

/**
 * D-171b (Alex 2026-12-09: «у додатку є лінки… для скачування з Pictory, чому я маю це робити руками?»):
 * a Pictory download link pasted into an episode of «Майстерня сценаріїв» is put on the channel by the
 * app itself: the MP4 is downloaded on the server and uploaded with the episode's title, description,
 * the channel's privacy and the "made for kids" mark (children's series). The episode then holds the
 * YouTube link, so the keeper adds it to the series playlist with a cover and the child's Відеотека
 * plays it. Only after the parent presses «Викласти на YouTube» on that episode (never from a pasted link or an
 * opened page); a retry of an approved episode (quota, a failed download) runs with the keeper when auto-publish is on.
 */
/** A worker lives at most 300 s (the page's maxDuration), so a mark older than 6 min belongs to a dead one
 * (2026-12-15: four episodes approved at once crashed together and stayed «Викладаю…» for 15 min). */
const BUSY_MS = 6 * 60_000;
const RETRY_MS = 6 * 60 * 60_000;
const MAX_BYTES = 1_500_000_000;

export interface SeriesUploadResult { uploaded: number; failed: number; waiting: number; quota?: boolean }

const toRef = (id: string, s: ScenarioSeries): SeriesRef => ({
  id, title: s.request.title.trim(), kind: s.request.kind, audience: s.request.audience,
  episodes: s.episodes.map(e => ({ title: e.title, logline: e.logline, videoUrl: e.videoUrl })),
});

/** Episodes the parent APPROVED for YouTube («Викласти на YouTube»), not there yet and not being uploaded now.
 * A pasted link alone never uploads anything (review of PR #292, Alex 2026-12-09). */
function pending(rows: { id: string; series: ScenarioSeries }[], only?: string, onlyIndex?: number) {
  const out: { id: string; series: ScenarioSeries; index: number; url: string }[] = [];
  const now = Date.now();
  for (const { id, series } of rows) {
    if (only && id !== only) continue;
    series.episodes.forEach((e, index) => {
      if (onlyIndex !== undefined && index !== onlyIndex) return;
      const url = episodeSource(e);
      if (!url) return;
      const y = e.youtube?.source === url ? e.youtube : undefined;
      if (!y?.approved) return;
      if (y?.busyAt && now - Date.parse(y.busyAt) < BUSY_MS) return;
      if (y?.error && now - Date.parse(y.at) < RETRY_MS) return;
      out.push({ id, series, index, url });
    });
  }
  return out;
}

/** For the series page: each episode's way to YouTube, and whether to start an uploader (none in flight). */
export function seriesUploadView(series: ScenarioSeries) {
  const now = Date.now();
  const upload = (e: ScenarioSeries["episodes"][number]) => {
    if (e.videoUrl && isYouTubeLink(e.videoUrl)) return "done" as const;
    const source = episodeSource(e);
    if (!source) return null;
    const y = e.youtube?.source === source ? e.youtube : undefined;
    if (!y?.approved) return "ready" as const; // a file or link, waiting for the parent's «Викласти на YouTube»
    if (y.error) return "failed" as const;
    return y.busyAt && now - Date.parse(y.busyAt) < BUSY_MS ? "uploading" as const : "waiting" as const;
  };
  const waiting = series.episodes.some(e => upload(e) === "waiting" || upload(e) === "uploading");
  return { upload, waiting };
}

export async function seriesUploadsWaiting(familyId: string) {
  return pending(await listSeries(familyId).catch(() => [])).length;
}

/** Downloads the video behind a pasted link. Only a direct file is accepted: a share page (HTML) is never
 * searched for "some" .mp4, because on 2026-12-09 that put a wrong video on the channel (the page's first
 * .mp4 was not the episode). */
export async function fetchVideo(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const res = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(150_000), headers: { "user-agent": "Mozilla/5.0 (AI-TUTOR uploader)" } });
  if (!res.ok) throw new Error(res.status === 403 || res.status === 404 || res.status === 410
    ? "Pictory не віддає відео за цим посиланням: мабуть, воно застаріло. Візьміть у Pictory нове посилання «Download» і вставте його замість старого."
    : `Pictory відповів помилкою ${res.status}. Спробую ще раз пізніше.`);
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_BYTES) throw new Error("Відео більше 1,5 ГБ: таке краще викласти на YouTube вручну.");
  const type = res.headers.get("content-type") ?? "";
  if (/text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error("Це посилання на сторінку перегляду в Pictory, а не на сам файл. Звідти я не можу надійно взяти саме цю серію, тому нічого не виклав. У Pictory натисніть «Download» і вставте посилання на файл MP4.");
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!looksLikeVideo(bytes)) throw new Error("За посиланням не відео MP4. У Pictory натисніть «Download» і скопіюйте посилання на сам файл.");
  return bytes;
}

/** The MP4 the parent uploaded from the computer (private storage), read piece by piece: up to 2 GB (D-254). */
async function storedVideo(path: string): Promise<VideoSource> {
  const { data, error } = await createServiceClient().storage.from(VIDEO_BUCKET).createSignedUrl(path, 3600);
  if (error || !data) throw new Error("Не знайшов завантажений файл серії. Завантаж відео ще раз.");
  const source = await rangeSource(data.signedUrl).catch(e => {
    console.error(`stored episode unreadable: ${(e as Error).message}`);
    throw new Error("Не вдалося прочитати завантажений файл серії. Спробую ще раз; якщо не допоможе, завантаж відео знову.");
  });
  if (!looksLikeVideo(await source.read(0, 64 * 1024))) throw new Error("Завантажений файл не схожий на відео MP4. Завантаж готове відео з Pictory ще раз.");
  return source;
}

/** Puts waiting episodes on the channel, one after another, until the time budget is used. */
/** Kill switch. Off after the wrong upload (2026-12-09); back on by Alex's rule (2026-12-09): the file is downloaded
 * exactly from the pasted link, nothing is searched; a page instead of a file is refused; the length is checked. */
export const PICTORY_UPLOADS_ENABLED = true;

export async function uploadSeriesVideos(familyId: string, opts: { access?: string; settings?: YouTubeSettings; seriesId?: string; index?: number; budgetMs?: number; max?: number } = {}): Promise<SeriesUploadResult> {
  const result: SeriesUploadResult = { uploaded: 0, failed: 0, waiting: 0 };
  if (!PICTORY_UPLOADS_ENABLED) return result;
  const settings = opts.settings ?? await getYouTubeSettings(familyId).catch(() => null);
  if (!settings) return result;
  const max = opts.max ?? 50;
  const first = pending(await listSeries(familyId).catch(() => []), opts.seriesId, opts.index);
  result.waiting = first.length;
  if (!first.length) return result;
  let access = opts.access;
  if (!access) {
    const refresh = openToken(settings.token);
    if (!refresh) return result;
    access = await youtubeAccessToken(refresh);
  }
  const deadline = Date.now() + (opts.budgetMs ?? 90_000);
  // One episode at a time, the list read afresh each round: episodes the parent approves meanwhile join this run
  // instead of starting a parallel one (several 300 MB files at once ran the server out of memory, 2026-12-15).
  const tried = new Set<string>();
  for (let round = 0; round < max && Date.now() < deadline; round++) {
    const list = round === 0 ? first : pending(await listSeries(familyId).catch(() => []), opts.seriesId, opts.index);
    const item = list.find(x => !tried.has(`${x.id}#${x.index}`));
    if (!item) break;
    tried.add(`${item.id}#${item.index}`);
    const ref = toRef(item.id, item.series);
    if (!await claimEpisodeUpload(familyId, item.id, item.index, item.url, BUSY_MS).catch(() => false)) continue;
    try {
      const video = item.url.startsWith(FILE_SOURCE) ? await storedVideo(item.url.slice(FILE_SOURCE.length)) : await fetchVideo(item.url);
      const seconds = video instanceof Uint8Array ? mp4Seconds(video) : await sourceSeconds(video);
      const problem = episodeLengthProblem(seconds, item.series.request);
      if (problem) throw new Error(problem);
      const title = seriesVideoTitle(ref, item.index);
      const uploaded = await uploadVideo(access, video, {
        title, description: seriesVideoDescription(ref, item.index),
        tags: [ref.title, item.series.episodes[item.index]!.title, ref.kind === "cartoon" ? "мультики українською" : "пізнавальні відео українською", "для дітей", "українською"].map(t => t.slice(0, 60)),
        privacy: settings.privacy, forKids: ref.audience === "kids",
      });
      await setEpisodeYouTube(familyId, item.id, item.index, { videoId: uploaded.videoId, source: item.url, approved: true, seconds: seconds ?? undefined, at: new Date().toISOString() }, `https://youtu.be/${uploaded.videoId}`);
      if (item.url.startsWith(FILE_SOURCE)) await createServiceClient().storage.from(VIDEO_BUCKET).remove([item.url.slice(FILE_SOURCE.length)]).catch(() => undefined);
      result.uploaded++;
      result.waiting = Math.max(0, result.waiting - 1);
      // The series playlist at once, with every episode already on the channel in order (not only at night).
      const fresh = (await listSeries(familyId).catch(() => [])).find(r => r.id === item.id)?.series ?? item.series;
      const onYouTube = new Map<number, string>();
      fresh.episodes.forEach((e, i) => { const id = e.youtube?.videoId ?? youtubeId(e.videoUrl); if (id) onYouTube.set(i, id); });
      onYouTube.set(item.index, uploaded.videoId);
      await syncSeriesPlaylist(access, familyId, toRef(item.id, fresh), onYouTube).catch(e => console.error(`series playlist failed for ${item.id}: ${(e as Error).message}`));
    } catch (error) {
      const quota = error instanceof YouTubeError && error.code === "quota";
      const text = quota ? "YouTube на сьогодні вичерпав ліміт завантажень. Продовжу сам наступного запуску." : (error as Error).message.slice(0, 300);
      console.error(`series upload failed for ${item.id}#${item.index}: ${(error as Error).message}`);
      await setEpisodeYouTube(familyId, item.id, item.index, { source: item.url, approved: true, error: text, at: new Date().toISOString() }).catch(() => undefined);
      result.failed++;
      if (quota) { result.quota = true; break; }
      if (error instanceof YouTubeError && error.code === "revoked") break;
    }
  }
  return result;
}

/** After the parent's «Викласти на YouTube»: put the approved episodes on the channel one after another, within the request's time. */
export function kickEpisodeUpload(familyId: string) {
  after(async () => {
    // Another run is putting an episode on YouTube now: it takes this one next (it re-reads the queue each round).
    if (await seriesUploadRunning(familyId)) return;
    await uploadSeriesVideos(familyId, { max: 10, budgetMs: 150_000 }).catch(e => console.error(`series upload failed: ${(e as Error).message}`));
  });
}

/** Whether some episode of this family is being put on YouTube right now (a live, not a dead, worker). */
export async function seriesUploadRunning(familyId: string) {
  const now = Date.now();
  return (await listSeries(familyId).catch(() => [])).some(({ series }) => series.episodes.some(e => {
    const y = e.youtube;
    return !!y?.busyAt && !y.videoId && !y.error && now - Date.parse(y.busyAt) < BUSY_MS;
  }));
}
