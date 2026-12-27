import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { getServerSecret } from "@/server/env";
import type { YouTubePrivacy } from "@/lib/youtube-metadata";
import type { TidyReport } from "./channel";

/**
 * ADR-054: the family's YouTube connection, one key-value row in `jobs` (like the
 * voice settings, D-148), so no SQL migration is needed. The refresh token is
 * encrypted with AES-256-GCM; the key is derived from the OAuth client secret,
 * the same passphrase the Drive token uses (ADR-024).
 */
export const YOUTUBE_SETTINGS_TYPE = "youtube.settings";
/** D-228: the adult courses channel (@AI-TUTOR-EDU) is its own connection, never mixed with the children's one. */
export const YOUTUBE_ADULT_SETTINGS_TYPE = "youtube.settings.adult";
export type YouTubeChannelKind = "kids" | "adult";
const settingsType = (kind: YouTubeChannelKind) => kind === "adult" ? YOUTUBE_ADULT_SETTINGS_TYPE : YOUTUBE_SETTINGS_TYPE;

export interface YouTubeSettings {
  token: string;
  channelId: string;
  channelTitle: string;
  channelHandle: string | null;
  connectedAt: string;
  /** Upload each lesson when the parent publishes it (default on). */
  auto: boolean;
  /** Alex 2026-12-03: new lessons are public, like the ones he uploaded by hand. */
  privacy: YouTubePrivacy;
  /** "grade:subjectId" -> playlist on the channel (the grade comes from the active academic year). */
  playlists: Record<string, string>;
  /** D-150: the last automatic tidy-up (after connecting and every night). */
  upkeep?: { at: string; report?: TidyReport; error?: string };
  /** D-150: the one-off check of finished lessons that were not on the channel yet. */
  audit?: { version: number; at: string; queued: number; linked: number; approved?: number; error?: string };
  /** Videos whose title and description were rewritten for search in this SEO_VERSION. */
  seo?: { version: number; done: string[] };
  /** D-162: «Від автора»: its playlist, lessons already announced, its videos (not for kids, comments on), the video in progress. */
  author?: { playlistId?: string; covered: string[]; videos: string[]; deckId?: string; at?: string; remade?: number; hidden?: string[] };
  /** Alex 2026-12-08: pairs of videos with near-identical titles already looked at ("a:b"). */
  titlePairs?: string[];
  /** D-171: the cartoon / video series playlists on the channel (scenario series id -> playlist id). */
  series?: Record<string, string>;
  /** D-171: series episodes the keeper already made public once (a later hide by hand is respected). */
  seriesPublished?: string[];
  /** D-163: videos that have the brand cover of this version; `blocked`: YouTube refused covers at `blockedAt`; tried again a day later. */
  covers?: { version: number; done: string[]; blocked?: string; blockedAt?: string };
  /** D-164: videos whose chapters were added (or found impossible) in this CHAPTERS_VERSION. */
  chapters?: { version: number; done: string[] };
  /** D-176: the channel's 2–6 s brand intro (file in the video_lessons bucket), put before every new lesson video. */
  intro?: { path: string; at: string; name?: string };
  /** D-192: when the latest new lesson videos were uploaded (a few a day, see youtube-pacing). */
  uploads?: string[];
  /** D-192: the parent's daily number of new lesson videos (0 = no limit); default in youtube-pacing. */
  dailyUploads?: number;
  /** D-192: literature videos already retitled "work first, then author". */
  workFirst?: string[];
  /** D-208: literature videos whose cover was drawn again (LITERATURE_COVER_VERSION). */
  literatureCovers?: { version: number; done: string[] };
  /** D-261: covers made by hand for rarely opened videos that are on YouTube ("videoId@rev"). */
  handCovers?: string[];
  /** D-164: the «Почни тут» playlist on the channel home and the lessons now in it. */
  startHere?: { playlistId: string; videos: string[] };
  /** D-211: Shorts cut from lessons (the keeper never treats them as lesson copies or retitles them). */
  shorts?: string[];
  /** D-214: when the team's own Shorts were uploaded (weekly limit). */
  shortUploads?: string[];
  /** D-214: the team makes Shorts with lessons by itself (default on). */
  autoShorts?: boolean;
  /** D-214: version of the one-off pick of the first Shorts from lessons already on the channel. */
  shortsBackfill?: number;
  /** D-245: the PAUSE_RECHECK_VERSION whose re-check of older lesson videos is finished. */
  pauseRecheck?: number;
  /** D-228 (adult channel): course studio project id -> its playlist and the modules still to upload, in order. */
  courses?: Record<string, { title: string; playlistId?: string; queue: string[] }>;
  /** D-232 (adult channel): About, keywords and watermark set in this ADULT_CHANNEL_SETUP_VERSION; the trailer video. */
  setup?: { version: number; at: string; error?: string; trailer?: string };
}

function rowId(familyId: string, kind: YouTubeChannelKind = "kids") {
  const h = createHash("sha256").update(`${familyId}:${settingsType(kind)}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function key() {
  const secret = getServerSecret("GOOGLE_OAUTH_CLIENT_SECRET");
  return secret ? createHash("sha256").update(`youtube-token:${secret}`).digest() : null;
}

export function sealToken(plain: string): string {
  const k = key();
  if (!k) throw new Error("Google OAuth client is not configured");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(b => b.toString("base64url")).join(".");
}

export function openToken(sealed: string): string | null {
  const k = key();
  const [iv, tag, data] = sealed.split(".").map(p => Buffer.from(p, "base64url"));
  if (!k || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", k, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export async function getYouTubeSettings(familyId: string, kind: YouTubeChannelKind = "kids"): Promise<YouTubeSettings | null> {
  const { data } = await forFamily(familyId).select("jobs", "payload").eq("type", settingsType(kind)).eq("id", rowId(familyId, kind)).maybeSingle<{ payload: YouTubeSettings | null }>();
  const s = data?.payload;
  return s?.token ? { ...s, auto: s.auto !== false, privacy: s.privacy ?? "public", playlists: s.playlists ?? {} } : null;
}

export async function saveYouTubeSettings(familyId: string, settings: YouTubeSettings, kind: YouTubeChannelKind = "kids") {
  const { error } = await forFamily(familyId).upsert("jobs", [{ id: rowId(familyId, kind), type: settingsType(kind), status: "done", payload: settings }], "id");
  if (error) throw new Error("Не вдалося зберегти налаштування YouTube.");
}

export async function updateYouTubeSettings(familyId: string, patch: Partial<YouTubeSettings>, kind: YouTubeChannelKind = "kids") {
  const current = await getYouTubeSettings(familyId, kind);
  if (!current) throw new Error("YouTube не підключено.");
  await saveYouTubeSettings(familyId, { ...current, ...patch }, kind);
}

/** The child's grade from the family's active academic year (NFR-PLAT-7: data, not code); null when none is set. */
export async function currentGrade(familyId: string): Promise<number | null> {
  const { data } = await forFamily(familyId).select("academic_years", "grade").eq("status", "active").maybeSingle<{ grade: number }>();
  return data?.grade ?? null;
}

export async function forgetYouTube(familyId: string, kind: YouTubeChannelKind = "kids") {
  const { error } = await forFamily(familyId).delete("jobs").eq("type", settingsType(kind)).eq("id", rowId(familyId, kind));
  if (error) throw new Error("Не вдалося відключити YouTube.");
}
