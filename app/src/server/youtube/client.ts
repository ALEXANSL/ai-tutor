import "server-only";
import { getServerSecret } from "@/server/env";
import type { YouTubePrivacy } from "@/lib/youtube-metadata";
import { assertPublicText } from "@/lib/youtube-public-text";
import type { VideoSource } from "./video-source";

/**
 * ADR-054: YouTube Data API v3 for the family's own channel. Free (daily quota),
 * reuses the Google OAuth client of the Drive connector (ADR-024) with the
 * `youtube` scope: upload, playlists and privacy changes of this channel only.
 */
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos";
export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube";
/** D-228: own subtitles (captions.insert) need this scope; asked only for the adult courses channel. */
export const YOUTUBE_CAPTIONS_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
const CAPTIONS_UPLOAD = "https://www.googleapis.com/upload/youtube/v3/captions";
const WATERMARK_UPLOAD = "https://www.googleapis.com/upload/youtube/v3/watermarks/set";
/** Shared with the Drive callback route, which also finishes the YouTube consent (same registered redirect URI). */
export const YOUTUBE_STATE_COOKIE = "youtube_oauth_state";
/** D-228: which channel the consent is for ("kids" or "adult"). */
export const YOUTUBE_CHANNEL_COOKIE = "youtube_oauth_channel";
/** Education (https://developers.google.com/youtube/v3/docs/videoCategories). */
const EDUCATION_CATEGORY = "27";

export type YouTubeErrorCode = "not_configured" | "revoked" | "quota" | "not_found" | "failed" | "wrong_channel";
export class YouTubeError extends Error {
  constructor(message: string, readonly code: YouTubeErrorCode, readonly status: number | null = null) { super(message); }
}

function client() {
  const clientId = getServerSecret("GOOGLE_OAUTH_CLIENT_ID");
  const clientSecret = getServerSecret("GOOGLE_OAUTH_CLIENT_SECRET");
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function youtubeAuthorizeUrl(redirectUri: string, state: string, captions = false): string | null {
  const c = client();
  if (!c) return null;
  return `${AUTH_URL}?${new URLSearchParams({
    client_id: c.clientId, redirect_uri: redirectUri, response_type: "code", scope: captions ? `${YOUTUBE_SCOPE} ${YOUTUBE_CAPTIONS_SCOPE}` : YOUTUBE_SCOPE,
    access_type: "offline", prompt: "consent select_account", include_granted_scopes: "false", state,
  })}`;
}

async function token(body: Record<string, string>, fetchImpl: typeof fetch) {
  const c = client();
  if (!c) throw new YouTubeError("Google OAuth client is not configured", "not_configured");
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...body, client_id: c.clientId, client_secret: c.clientSecret }), signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; scope?: string };
  if (!res.ok || !json.access_token) {
    throw new YouTubeError(`token request rejected (${res.status} ${json.error ?? ""})`, json.error === "invalid_grant" ? "revoked" : "failed", res.status);
  }
  return json;
}

export async function exchangeYouTubeCode(code: string, redirectUri: string, fetchImpl: typeof fetch = fetch) {
  const json = await token({ code, redirect_uri: redirectUri, grant_type: "authorization_code" }, fetchImpl);
  if (!json.refresh_token) throw new YouTubeError("Google returned no refresh token", "failed");
  const scopes = json.scope?.split(" ");
  if (scopes && !scopes.includes(YOUTUBE_SCOPE)) throw new YouTubeError("YouTube permission was not granted", "revoked");
  return { accessToken: json.access_token!, refreshToken: json.refresh_token, captions: !scopes || scopes.includes(YOUTUBE_CAPTIONS_SCOPE) };
}

export async function youtubeAccessToken(refreshToken: string, fetchImpl: typeof fetch = fetch) {
  return (await token({ refresh_token: refreshToken, grant_type: "refresh_token" }, fetchImpl)).access_token!;
}

async function call<T>(access: string, method: string, path: string, body: unknown, fetchImpl: typeof fetch): Promise<T> {
  const res = await fetchImpl(`${API}/${path}`, {
    method, headers: { authorization: `Bearer ${access}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({})) as T & { error?: { message?: string; errors?: { reason?: string }[] } };
  if (!res.ok) throw apiError(res.status, json.error);
  return json;
}

function apiError(status: number, error?: { message?: string; errors?: { reason?: string }[] }) {
  const reason = error?.errors?.[0]?.reason ?? "";
  const code: YouTubeErrorCode = status === 401 ? "revoked"
    : /quota|uploadLimit|rateLimit/i.test(reason) ? "quota"
    : status === 404 ? "not_found" : "failed";
  return new YouTubeError(`YouTube API ${status} ${reason}: ${error?.message ?? ""}`.slice(0, 300), code, status);
}

/**
 * D-245 (Alex 2026-12-20): YouTube's own limit on videos a channel may upload in 24 hours
 * (uploadLimitExceeded) is not the API quota in Google Cloud; the parent sees which one it is.
 */
export function quotaWaitText(error: unknown) {
  return /uploadLimitExceeded/.test((error as Error)?.message ?? "")
    ? "YouTube тимчасово не приймає нові відео: канал досяг ліміту завантажень за добу (це ліміт каналу, не квота Google Cloud). Автоматична спроба через 3 години."
    : "Денний ліміт YouTube вичерпано. Автоматична спроба через 3 години.";
}

export async function myChannel(access: string, fetchImpl: typeof fetch = fetch) {
  const json = await call<{ items?: { id: string; snippet: { title: string; customUrl?: string } }[] }>(access, "GET", "channels?part=snippet&mine=true", null, fetchImpl);
  const channel = json.items?.[0];
  if (!channel) throw new YouTubeError("This Google account has no YouTube channel", "not_found");
  return { id: channel.id, title: channel.snippet.title, handle: channel.snippet.customUrl ?? null };
}

/**
 * D-232b: an unverified channel takes videos of at most 15 minutes and YouTube rejects a longer one only
 * after the upload («відео задовге»). `allowed` = the channel may upload long videos.
 */
export async function longUploadsAllowed(access: string, fetchImpl: typeof fetch = fetch) {
  const json = await call<{ items?: { status?: { longUploadsStatus?: string } }[] }>(access, "GET", "channels?part=status&mine=true", null, fetchImpl);
  return json.items?.[0]?.status?.longUploadsStatus === "allowed";
}

export async function myPlaylists(access: string, fetchImpl: typeof fetch = fetch) {
  const out: { id: string; title: string; description?: string }[] = [];
  let page = "";
  for (let i = 0; i < 10; i++) {
    const json = await call<{ items?: { id: string; snippet: { title: string; description?: string } }[]; nextPageToken?: string }>(
      access, "GET", `playlists?part=snippet&mine=true&maxResults=50${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, null, fetchImpl);
    out.push(...(json.items ?? []).map(p => ({ id: p.id, title: p.snippet.title, description: p.snippet.description })));
    if (!json.nextPageToken) break;
    page = json.nextPageToken;
  }
  return out;
}

export async function createPlaylist(access: string, title: string, privacy: YouTubePrivacy, fetchImpl: typeof fetch = fetch, language = "uk") {
  assertPublicText({ playlistTitle: title });
  const json = await call<{ id: string }>(access, "POST", "playlists?part=snippet,status", {
    snippet: { title, defaultLanguage: language }, status: { privacyStatus: privacy },
  }, fetchImpl);
  return json.id;
}

/** `position` (from 0) puts the video at that place; without it the video goes to the end. */
export async function addToPlaylist(access: string, playlistId: string, videoId: string, fetchImpl: typeof fetch = fetch, position?: number) {
  const json = await call<{ id: string }>(access, "POST", "playlistItems?part=snippet", {
    snippet: { playlistId, resourceId: { kind: "youtube#video", videoId }, ...(position === undefined ? {} : { position }) },
  }, fetchImpl);
  return json.id;
}

export async function removeFromPlaylist(access: string, playlistItemId: string, fetchImpl: typeof fetch = fetch) {
  await call(access, "DELETE", `playlistItems?id=${encodeURIComponent(playlistItemId)}`, null, fetchImpl);
}

/** Only the privacy changes; "made for kids" is restated because YouTube requires it on every status update. */
export async function setVideoPrivacy(access: string, videoId: string, privacy: YouTubePrivacy, fetchImpl: typeof fetch = fetch, forKids = true) {
  await call(access, "PUT", "videos?part=status", { id: videoId, status: { privacyStatus: privacy, selfDeclaredMadeForKids: forKids } }, fetchImpl);
}

/** `forKids: false` only for the parent's own videos for families (D-162 «Від автора»): comments allowed there. */
export interface VideoMeta { title: string; description: string; tags: string[]; privacy: YouTubePrivacy; forKids?: boolean; language?: "uk" | "en"; /** D-237: the primary sources a news video links to (the only outside links allowed). */ allowedLinks?: string[]; /** D-243: an adult AI-course module, where the word «prompt» is the subject. */ aiCourse?: boolean }

/** YouTube takes pieces in multiples of 256 KB. */
const PIECE = 16 * 1024 * 1024;

/** D-254: sends a big video in 16 MB pieces, the next one read while the current one goes up. After a broken
 * connection YouTube is asked how much it already has, so nothing is sent twice and no second video appears. */
export async function putInPieces(location: string, video: VideoSource, fetchImpl: typeof fetch = fetch, piece = PIECE, pauseMs = 1000): Promise<Response> {
  const send = (range: string, body?: Uint8Array) => fetchImpl(location, {
    method: "PUT", redirect: "manual", headers: { "content-type": "video/mp4", "content-range": range },
    body: (body ?? new Uint8Array(0)) as unknown as BodyInit, signal: AbortSignal.timeout(120_000),
  });
  const read = (from: number) => {
    const bytes = video.read(from, Math.min(from + piece, video.size));
    bytes.catch(() => undefined); // awaited below; must not count as unhandled when the upload fails first
    return { from, bytes };
  };
  let at = 0;
  let failures = 0;
  let current = read(0);
  let ask = false;
  while (true) {
    let res: Response | null = null;
    let next: ReturnType<typeof read> | null = null;
    if (ask) res = await send(`bytes */${video.size}`).catch(() => null);
    else {
      if (current.from !== at) current = read(at);
      const bytes = await current.bytes;
      const end = at + bytes.length;
      next = end < video.size ? read(end) : null;
      res = await send(`bytes ${at}-${end - 1}/${video.size}`, bytes).catch(() => null);
    }
    if (res?.status === 308) {
      const got = /-(\d+)$/.exec(res.headers.get("range") ?? "");
      const has = got ? Number(got[1]) + 1 : 0;
      await res.body?.cancel().catch(() => undefined);
      if (has > at) failures = 0;
      else if (!ask && ++failures > 5) throw new YouTubeError("YouTube stopped taking the video", "failed");
      at = has;
      ask = false;
      if (next) current = next;
      continue;
    }
    if (res && res.status < 500) return res; // done (the video), or a final refusal
    if (++failures > 5) { if (res) return res; throw new YouTubeError("YouTube did not answer while the video was going up", "failed"); }
    await res?.body?.cancel().catch(() => undefined);
    await new Promise(resolve => setTimeout(resolve, pauseMs * 2 ** (failures - 1)));
    ask = true;
  }
}

/** Resumable upload: a lesson MP4 (tens of MB, in memory) in one PUT, a big stored video in pieces. */
export async function uploadVideo(access: string, video: Uint8Array | VideoSource, meta: VideoMeta, fetchImpl: typeof fetch = fetch) {
  assertPublicText({ title: meta.title, description: meta.description, tags: meta.tags, allowedLinks: meta.allowedLinks, aiCourse: meta.aiCourse });
  const start = await fetchImpl(`${UPLOAD}?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${access}`, "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": "video/mp4", "x-upload-content-length": String(video instanceof Uint8Array ? video.length : video.size),
    },
    body: JSON.stringify({
      snippet: { title: meta.title, description: meta.description, tags: meta.tags, categoryId: EDUCATION_CATEGORY, defaultLanguage: meta.language ?? "uk", defaultAudioLanguage: meta.language ?? "uk" },
      // Lessons are made for school children: YouTube requires the "made for kids" mark (COPPA).
      status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: meta.forKids ?? true, embeddable: true, license: "youtube" },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!start.ok) throw apiError(start.status, ((await start.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } }).error);
  const location = start.headers.get("location");
  if (!location) throw new YouTubeError("YouTube did not return an upload address", "failed");
  const put = video instanceof Uint8Array ? await fetchImpl(location, {
    method: "PUT", headers: { "content-type": "video/mp4", "content-length": String(video.length) },
    body: video as unknown as BodyInit, signal: AbortSignal.timeout(240_000),
  }) : await putInPieces(location, video, fetchImpl);
  const json = await put.json().catch(() => ({})) as { id?: string; status?: { privacyStatus?: YouTubePrivacy; uploadStatus?: string }; error?: { message?: string; errors?: { reason?: string }[] } };
  if (!put.ok || !json.id) throw apiError(put.status, json.error);
  return { videoId: json.id, privacy: json.status?.privacyStatus ?? meta.privacy };
}

/** Playlist rename (YouTube's update replaces the whole snippet, so the language is restated). */
export async function renamePlaylist(access: string, playlistId: string, title: string, fetchImpl: typeof fetch = fetch) {
  assertPublicText({ playlistTitle: title });
  await call(access, "PUT", "playlists?part=snippet", { id: playlistId, snippet: { title, defaultLanguage: "uk" } }, fetchImpl);
}

/** Playlist title and description together (the update replaces the whole snippet). */
export async function describePlaylist(access: string, playlistId: string, title: string, description: string, fetchImpl: typeof fetch = fetch, language = "uk", aiCourse = false) {
  assertPublicText({ playlistTitle: title, description, aiCourse });
  await call(access, "PUT", "playlists?part=snippet", { id: playlistId, snippet: { title, description, defaultLanguage: language } }, fetchImpl);
}

/**
 * Channel keywords and language/country for search. The update replaces all of brandingSettings,
 * so the current settings are read and sent back. An empty description or an earlier version of the
 * family story ("Я тато…") or of the app's own adult About ("AI Tutor Edu: …", Alex 2026-12-25) is set
 * to the current one; any other text of the parent's stays, with the story added on top once. Their
 * own keywords stay.
 */
/**
 * D-232c: an English (or other) translation of the channel's About; YouTube picks it by the viewer's
 * language. The name stays the channel's own (the owner may rename it in Studio).
 */
export async function setChannelLocalization(access: string, language: string, description: string, fetchImpl: typeof fetch = fetch) {
  type Localized = Record<string, { title: string; description: string }>;
  const json = await call<{ items?: { id: string; snippet?: { title?: string }; localizations?: Localized }[] }>(access, "GET", "channels?part=snippet,localizations&mine=true", null, fetchImpl);
  const item = json.items?.[0];
  const title = item?.snippet?.title;
  if (!item || !title) return false;
  const current = item.localizations?.[language];
  if (current?.title === title && current.description === description) return false;
  assertPublicText({ description });
  await call(access, "PUT", "channels?part=localizations", { id: item.id, localizations: { ...(item.localizations ?? {}), [language]: { title, description } } }, fetchImpl);
  return true;
}

/** Clean, short, comma-separated channel keywords within YouTube's 500 characters. */
export function channelKeywordList(keywords: string[]) {
  const clean = keywords.map(k => k.replace(/["'«»<>,:;|]/g, " ").replace(/\s+/g, " ").trim().toLowerCase())
    .filter(k => k && k.length <= 30 && k.split(" ").length <= 4);
  const out: string[] = [];
  let length = 0;
  for (const k of [...new Set(clean)]) {
    if (length + k.length + 2 > 450) break;
    out.push(k);
    length += k.length + 2;
  }
  return out.join(", ");
}

export async function tuneChannelSearch(access: string, keywords: string[], description: string, fetchImpl: typeof fetch = fetch) {
  type Branding = { channel?: Record<string, unknown> & { keywords?: string; description?: string }; [k: string]: unknown };
  const json = await call<{ items?: { id: string; brandingSettings?: Branding }[] }>(access, "GET", "channels?part=brandingSettings&mine=true", null, fetchImpl);
  const item = json.items?.[0];
  if (!item) return false;
  const current = item.brandingSettings?.channel ?? {};
  // Alex 2026-12-09: YouTube Studio reads channel keywords as a comma-separated list (≤ 500 characters);
  // the old space-and-quotes form merged into one over-long keyword that Studio marks as an error.
  // The keeper owns this field: short channel-wide keywords only, never a lesson's or course's name.
  const keywordsText = channelKeywordList(keywords);
  const channel = { ...current, keywords: keywordsText, description: !current.description?.trim() || /я тато/iu.test(current.description) || /^AI Tutor Edu:/u.test(current.description.trim()) ? description : current.description.includes(description.slice(0, 40)) ? current.description : `${description}\n\n${current.description}`, defaultLanguage: "uk", country: (current as { country?: string }).country ?? "UA" };
  if (channel.keywords === current.keywords && channel.description === current.description && current.defaultLanguage === "uk") return false;
  if (channel.description !== current.description) assertPublicText({ description: channel.description });
  await call(access, "PUT", "channels?part=brandingSettings", { id: item.id, brandingSettings: { ...item.brandingSettings, channel } }, fetchImpl);
  return true;
}

/** A home-page shelf of the channel with these playlists (named after the grade), created or updated by title. */
export async function upsertPlaylistSection(access: string, title: string, playlistIds: string[], fetchImpl: typeof fetch = fetch) {
  const json = await call<{ items?: { id: string; snippet: { type: string; title?: string; position?: number } }[] }>(access, "GET", "channelSections?part=snippet&mine=true", null, fetchImpl);
  const existing = json.items?.find(s => s.snippet.type === "multiplePlaylists" && s.snippet.title === title);
  const body = { snippet: { type: "multiplePlaylists", title, position: existing?.snippet.position ?? 0 }, contentDetails: { playlists: playlistIds.slice(0, 50) } };
  if (existing) await call(access, "PUT", "channelSections?part=snippet,contentDetails", { id: existing.id, ...body }, fetchImpl);
  else await call(access, "POST", "channelSections?part=snippet,contentDetails", body, fetchImpl);
}

export interface ChannelVideo {
  id: string;
  snippet: { title: string; publishedAt?: string; description?: string; tags?: string[]; categoryId?: string; defaultLanguage?: string; defaultAudioLanguage?: string };
  status: { privacyStatus: YouTubePrivacy; publishAt?: string; embeddable?: boolean; license?: string; publicStatsViewable?: boolean; selfDeclaredMadeForKids?: boolean; madeForKids?: boolean;
    /** "uploaded" while YouTube still processes it; "processed" when it plays; failed/rejected/deleted never will. */
    uploadStatus?: "uploaded" | "processed" | "failed" | "rejected" | "deleted" };
}

/**
 * Alex 2026-12-16 («Земля і Місяць… на ютюб висить вже добу — обробляється»): an upload cut off half way
 * (the server ran out of memory on 2026-12-15) leaves a video that never finishes processing. Such a video
 * is not an episode on the channel: it must not be linked, and an episode linked to it goes up again.
 */
export function brokenUpload(video: ChannelVideo, now = Date.now()) {
  const status = video.status.uploadStatus;
  if (status === "failed" || status === "rejected" || status === "deleted") return true;
  const at = video.snippet.publishedAt ? Date.parse(video.snippet.publishedAt) : NaN;
  return status === "uploaded" && Number.isFinite(at) && now - at > 6 * 60 * 60_000;
}

/** Every video uploaded to the channel (its "uploads" list), up to 500. */
export async function myUploads(access: string, fetchImpl: typeof fetch = fetch): Promise<ChannelVideo[]> {
  const channel = await call<{ items?: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(access, "GET", "channels?part=contentDetails&mine=true", null, fetchImpl);
  const uploads = channel.items?.[0]?.contentDetails.relatedPlaylists.uploads;
  if (!uploads) return [];
  const ids: string[] = [];
  let page = "";
  for (let i = 0; i < 10; i++) {
    const json = await call<{ items?: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>(access, "GET",
      `playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(uploads)}${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, null, fetchImpl);
    ids.push(...(json.items ?? []).map(item => item.contentDetails.videoId));
    if (!json.nextPageToken) break;
    page = json.nextPageToken;
  }
  const videos: ChannelVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const json = await call<{ items?: ChannelVideo[] }>(access, "GET", `videos?part=snippet,status&id=${ids.slice(i, i + 50).join(",")}`, null, fetchImpl);
    videos.push(...(json.items ?? []));
  }
  return videos;
}

/** Videos already in a playlist, to know which subject a hand-uploaded video belongs to. */
export async function playlistVideoIds(access: string, playlistId: string, fetchImpl: typeof fetch = fetch) {
  const json = await call<{ items?: { contentDetails: { videoId: string } }[] }>(access, "GET",
    `playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(playlistId)}`, null, fetchImpl);
  return (json.items ?? []).map(item => item.contentDetails.videoId);
}

/** Fills in the text of a video; every other snippet field is sent back unchanged (YouTube replaces the whole part). */
export async function updateVideoSnippet(access: string, video: ChannelVideo, snippet: ChannelVideo["snippet"], fetchImpl: typeof fetch = fetch, aiCourse = false) {
  const next = { ...video.snippet, ...snippet };
  assertPublicText({ title: next.title, description: next.description ?? "", tags: next.tags ?? [], aiCourse });
  await call(access, "PUT", "videos?part=snippet", { id: video.id, snippet: {
    title: next.title, description: next.description ?? "", tags: next.tags ?? [], categoryId: next.categoryId ?? EDUCATION_CATEGORY,
    ...(next.defaultLanguage ? { defaultLanguage: next.defaultLanguage } : {}), ...(next.defaultAudioLanguage ? { defaultAudioLanguage: next.defaultAudioLanguage } : {}),
  } }, fetchImpl);
}

/** Marks a video "made for kids", keeping its privacy and a scheduled premiere time as they are. */
export async function markMadeForKids(access: string, video: ChannelVideo, fetchImpl: typeof fetch = fetch) {
  const { privacyStatus, publishAt, embeddable, license, publicStatsViewable } = video.status;
  // A scheduled premiere keeps its time only while it is still in the future (YouTube refuses a past one).
  const scheduled = publishAt && Date.parse(publishAt) > Date.now() ? { publishAt } : {};
  await call(access, "PUT", "videos?part=status", { id: video.id, status: { privacyStatus, ...scheduled, embeddable, license, publicStatsViewable, selfDeclaredMadeForKids: true } }, fetchImpl);
}

export const YOUTUBE_EDUCATION_CATEGORY = EDUCATION_CATEGORY;

/** D-163: the video's custom cover (JPEG ≤ 2 MB). YouTube allows it only on verified channels:
 * a 403 there comes back as code "failed" with reason "forbidden". */
export async function setThumbnail(access: string, videoId: string, jpeg: Uint8Array, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": "image/jpeg" },
    body: jpeg as unknown as BodyInit, signal: AbortSignal.timeout(60_000),
  });
  if (res.ok) return;
  const json = await res.json().catch(() => ({})) as { error?: { message?: string; errors?: { reason?: string }[] } };
  // A 403 is also how YouTube answers when the daily quota is spent: that is code "quota", never "not allowed".
  const error = apiError(res.status, json.error);
  if (res.status === 403 && error.code !== "quota") throw new YouTubeError(`thumbnails not allowed: ${json.error?.message ?? "forbidden"}`, "failed", 403);
  throw error;
}

/** D-164: the items of a playlist (item id to remove one, video id), up to 50. */
export async function playlistItems(access: string, playlistId: string, fetchImpl: typeof fetch = fetch) {
  const json = await call<{ items?: { id: string; contentDetails: { videoId: string } }[] }>(access, "GET",
    `playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(playlistId)}`, null, fetchImpl);
  return (json.items ?? []).map(item => ({ itemId: item.id, videoId: item.contentDetails.videoId }));
}

/** D-164: the video new visitors (not subscribed) see first on the channel home. False when it is already set. */
export async function setChannelTrailer(access: string, videoId: string, fetchImpl: typeof fetch = fetch) {
  type Branding = { channel?: Record<string, unknown> & { unsubscribedTrailer?: string }; [k: string]: unknown };
  const json = await call<{ items?: { id: string; brandingSettings?: Branding }[] }>(access, "GET", "channels?part=brandingSettings&mine=true", null, fetchImpl);
  const item = json.items?.[0];
  if (!item || item.brandingSettings?.channel?.unsubscribedTrailer === videoId) return false;
  const channel = { ...item.brandingSettings?.channel, unsubscribedTrailer: videoId };
  await call(access, "PUT", "channels?part=brandingSettings", { id: item.id, brandingSettings: { ...item.brandingSettings, channel } }, fetchImpl);
  return true;
}

/** D-164: a home-page shelf with the videos of one playlist, first on the page when it is new. */
export async function upsertSinglePlaylistSection(access: string, playlistId: string, fetchImpl: typeof fetch = fetch) {
  const json = await call<{ items?: { id: string; snippet: { type: string }; contentDetails?: { playlists?: string[] } }[] }>(access, "GET", "channelSections?part=snippet,contentDetails&mine=true", null, fetchImpl);
  if (json.items?.some(s => s.snippet.type === "singlePlaylist" && s.contentDetails?.playlists?.includes(playlistId))) return false;
  await call(access, "POST", "channelSections?part=snippet,contentDetails", { snippet: { type: "singlePlaylist", position: 0 }, contentDetails: { playlists: [playlistId] } }, fetchImpl);
  return true;
}

/**
 * D-228: our own subtitles from the narration text (exact words, not YouTube's guesses).
 * One multipart request: the caption track's snippet, then the SRT file.
 */
export async function uploadCaptions(access: string, videoId: string, srt: string, language = "uk", name = "Українська", fetchImpl: typeof fetch = fetch) {
  const boundary = `cap${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const body = [
    `--${boundary}`, "Content-Type: application/json; charset=UTF-8", "",
    JSON.stringify({ snippet: { videoId, language, name, isDraft: false } }),
    `--${boundary}`, "Content-Type: application/octet-stream", "", srt, `--${boundary}--`, "",
  ].join("\r\n");
  const res = await fetchImpl(`${CAPTIONS_UPLOAD}?part=snippet&uploadType=multipart`, {
    method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": `multipart/related; boundary=${boundary}` },
    body, signal: AbortSignal.timeout(60_000),
  });
  const json = await res.json().catch(() => ({})) as { id?: string; error?: { message?: string; errors?: { reason?: string }[] } };
  if (!res.ok || !json.id) throw apiError(res.status, json.error);
  return json.id;
}

/**
 * D-232: the channel's watermark over all its videos (YouTube shows it in the player's corner and
 * links it to «Підписатися»). The whole video, from the first second. One multipart request.
 */
export async function setWatermark(access: string, channelId: string, png: Uint8Array, fetchImpl: typeof fetch = fetch) {
  const boundary = `wm${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const head = new TextEncoder().encode([
    `--${boundary}`, "Content-Type: application/json; charset=UTF-8", "",
    JSON.stringify({ timing: { type: "offsetFromStart", offsetMs: 0 } }),
    `--${boundary}`, "Content-Type: image/png", "", "",
  ].join("\r\n"));
  const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + png.length + tail.length);
  body.set(head, 0); body.set(png, head.length); body.set(tail, head.length + png.length);
  const res = await fetchImpl(`${WATERMARK_UPLOAD}?channelId=${encodeURIComponent(channelId)}&uploadType=multipart`, {
    method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": `multipart/related; boundary=${boundary}` },
    body: body as unknown as BodyInit, signal: AbortSignal.timeout(60_000),
  });
  if (res.ok || res.status === 204) return;
  const json = await res.json().catch(() => ({})) as { error?: { message?: string; errors?: { reason?: string }[] } };
  throw apiError(res.status, json.error);
}

/** D-232a: takes the watermark off a channel (used to undo it on a channel connected by mistake). */
export async function unsetWatermark(access: string, channelId: string, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(`${API}/watermarks/unset?channelId=${encodeURIComponent(channelId)}`, {
    method: "POST", headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(30_000),
  });
  if (res.ok || res.status === 204) return;
  const json = await res.json().catch(() => ({})) as { error?: { message?: string; errors?: { reason?: string }[] } };
  throw apiError(res.status, json.error);
}

/**
 * D-232a: takes the app's About text and keywords back off a channel connected by mistake: a field
 * that still holds exactly what the app set is emptied; anything the owner changed since stays.
 */
export async function clearChannelText(access: string, description: string, keywords: string[], fetchImpl: typeof fetch = fetch) {
  type Branding = { channel?: Record<string, unknown> & { keywords?: string; description?: string }; [k: string]: unknown };
  const json = await call<{ items?: { id: string; brandingSettings?: Branding }[] }>(access, "GET", "channels?part=brandingSettings&mine=true", null, fetchImpl);
  const item = json.items?.[0];
  if (!item) return false;
  const current = item.brandingSettings?.channel ?? {};
  const ours = channelKeywordList(keywords);
  const channel = { ...current };
  let changed = false;
  if (current.description?.trim() === description.trim()) { channel.description = ""; changed = true; }
  else if (current.description?.includes(description)) { channel.description = current.description.replace(description, "").trim(); changed = true; }
  // YouTube gives the keywords back in its own format (quoted, space-separated): two of ours mark the set as ours.
  const now = current.keywords?.toLowerCase() ?? "";
  if (now && ours.split(", ").filter(k => k.includes(" ") && now.includes(k)).length >= 2) { channel.keywords = ""; changed = true; }
  if (!changed) return false;
  await call(access, "PUT", "channels?part=brandingSettings", { id: item.id, brandingSettings: { ...item.brandingSettings, channel } }, fetchImpl);
  return true;
}
