import "server-only";
import { after } from "next/server";
import { claimEpisodeUpload, listSeries, setEpisodeYouTube } from "@/server/scenarios/service";
import type { ScenarioSeries } from "@/lib/scenario-studio";
import { isYouTubeLink, looksLikeVideo, mp4InPage, seriesVideoDescription, seriesVideoTitle, type SeriesRef } from "@/lib/youtube-series";
import { uploadVideo, YouTubeError, youtubeAccessToken } from "./client";
import { getYouTubeSettings, openToken, type YouTubeSettings } from "./settings";

/**
 * D-171b (Alex 2026-12-09: «у додатку є лінки… для скачування з Pictory, чому я маю це робити руками?»):
 * a Pictory download link pasted into an episode of «Майстерня сценаріїв» is put on the channel by the
 * app itself: the MP4 is downloaded on the server and uploaded with the episode's title, description,
 * the channel's privacy and the "made for kids" mark (children's series). The episode then holds the
 * YouTube link, so the keeper adds it to the series playlist with a cover and the child's Відеотека
 * plays it. Runs when the link is saved, when the series page is opened and on every keeper run.
 */
const BUSY_MS = 15 * 60_000;
const RETRY_MS = 6 * 60 * 60_000;
const MAX_BYTES = 1_500_000_000;

export interface SeriesUploadResult { uploaded: number; failed: number; waiting: number; quota?: boolean }

const toRef = (id: string, s: ScenarioSeries): SeriesRef => ({
  id, title: s.request.title.trim(), idea: s.request.idea, kind: s.request.kind, audience: s.request.audience,
  episodes: s.episodes.map(e => ({ title: e.title, logline: e.logline, videoUrl: e.videoUrl })),
});

/** Episodes with a pasted file link that is not on YouTube yet (and not being uploaded right now). */
function pending(rows: { id: string; series: ScenarioSeries }[], only?: string) {
  const out: { id: string; series: ScenarioSeries; index: number; url: string }[] = [];
  const now = Date.now();
  for (const { id, series } of rows) {
    if (only && id !== only) continue;
    series.episodes.forEach((e, index) => {
      const url = e.videoUrl;
      if (!url || isYouTubeLink(url)) return;
      const y = e.youtube?.source === url ? e.youtube : undefined;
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
  const upload = (e: ScenarioSeries["episodes"][number]) => !e.videoUrl ? null : isYouTubeLink(e.videoUrl) ? "done" as const
    : e.youtube?.source === e.videoUrl && e.youtube.error ? "failed" as const : "waiting" as const;
  const inFlight = series.episodes.some(e => e.youtube?.busyAt && e.youtube.source === e.videoUrl && now - Date.parse(e.youtube.busyAt) < BUSY_MS);
  const waiting = series.episodes.some(e => upload(e) === "waiting");
  return { upload, uploading: waiting && !inFlight, waiting };
}

export async function seriesUploadsWaiting(familyId: string) {
  return pending(await listSeries(familyId).catch(() => [])).length;
}

/** Downloads the video behind a pasted link: a direct file, or the first .mp4 on a share page. */
export async function fetchVideo(url: string, fetchImpl: typeof fetch = fetch, depth = 0): Promise<Uint8Array> {
  const res = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(150_000), headers: { "user-agent": "Mozilla/5.0 (AI-TUTOR uploader)" } });
  if (!res.ok) throw new Error(res.status === 403 || res.status === 404 || res.status === 410
    ? "Pictory не віддає відео за цим посиланням: мабуть, воно застаріло. Візьміть у Pictory нове посилання «Download» і вставте його замість старого."
    : `Pictory відповів помилкою ${res.status}. Спробую ще раз пізніше.`);
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_BYTES) throw new Error("Відео більше 1,5 ГБ: таке краще викласти на YouTube вручну.");
  const type = res.headers.get("content-type") ?? "";
  if (/text\/html/i.test(type)) {
    const next = depth === 0 ? mp4InPage(await res.text(), res.url || url) : null;
    if (!next) throw new Error("За посиланням сторінка, а не файл відео. У Pictory натисніть «Download» і скопіюйте посилання на сам файл MP4.");
    return fetchVideo(next, fetchImpl, depth + 1);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!looksLikeVideo(bytes)) throw new Error("За посиланням не відео MP4. У Pictory натисніть «Download» і скопіюйте посилання на сам файл.");
  return bytes;
}

/** Puts waiting episodes on the channel, one after another, until the time budget is used. */
export async function uploadSeriesVideos(familyId: string, opts: { access?: string; settings?: YouTubeSettings; seriesId?: string; budgetMs?: number } = {}): Promise<SeriesUploadResult> {
  const result: SeriesUploadResult = { uploaded: 0, failed: 0, waiting: 0 };
  const settings = opts.settings ?? await getYouTubeSettings(familyId).catch(() => null);
  if (!settings) return result;
  const todo = pending(await listSeries(familyId).catch(() => []), opts.seriesId);
  result.waiting = todo.length;
  if (!todo.length) return result;
  let access = opts.access;
  if (!access) {
    const refresh = openToken(settings.token);
    if (!refresh) return result;
    access = await youtubeAccessToken(refresh);
  }
  const deadline = Date.now() + (opts.budgetMs ?? 90_000);
  for (const item of todo) {
    if (Date.now() > deadline) break;
    const ref = toRef(item.id, item.series);
    if (!await claimEpisodeUpload(familyId, item.id, item.index, item.url, BUSY_MS).catch(() => false)) continue;
    try {
      const bytes = await fetchVideo(item.url);
      const title = seriesVideoTitle(ref, item.index);
      const uploaded = await uploadVideo(access, bytes, {
        title, description: seriesVideoDescription(ref, item.index),
        tags: [ref.title, item.series.episodes[item.index]!.title, ref.kind === "cartoon" ? "мультики українською" : "пізнавальні відео українською", "для дітей", "українською"].map(t => t.slice(0, 60)),
        privacy: settings.privacy, forKids: ref.audience === "kids",
      });
      await setEpisodeYouTube(familyId, item.id, item.index, { videoId: uploaded.videoId, source: item.url, at: new Date().toISOString() }, `https://youtu.be/${uploaded.videoId}`);
      result.uploaded++;
      result.waiting--;
    } catch (error) {
      const quota = error instanceof YouTubeError && error.code === "quota";
      const text = quota ? "YouTube на сьогодні вичерпав ліміт завантажень. Продовжу сам наступного запуску." : (error as Error).message.slice(0, 300);
      console.error(`series upload failed for ${item.id}#${item.index}: ${(error as Error).message}`);
      await setEpisodeYouTube(familyId, item.id, item.index, { source: item.url, error: text, at: new Date().toISOString() }).catch(() => undefined);
      result.failed++;
      if (quota) { result.quota = true; break; }
      if (error instanceof YouTubeError && error.code === "revoked") break;
    }
  }
  return result;
}

/** After the response (a saved link, an opened series page): upload what is waiting, within the request's time. */
export function kickSeriesUploads(familyId: string, seriesId?: string) {
  after(async () => {
    await uploadSeriesVideos(familyId, { seriesId, budgetMs: 150_000 }).catch(e => console.error(`series uploads failed: ${(e as Error).message}`));
  });
}
