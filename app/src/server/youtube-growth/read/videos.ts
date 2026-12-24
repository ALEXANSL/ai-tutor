import "server-only";
import { videoCardSchema, type VideoCard } from "@/lib/youtube-growth/contracts";
import { listStudioDeckVideos } from "@/server/decks/store";
import { listDeckShorts } from "@/server/youtube/short-store";
import type { GrowthAccess } from "../auth/connection";

const API = "https://www.googleapis.com/youtube/v3/videos";
/** What videos.list takes at once. 200 videos make the four requests one panel may spend. */
const PAGE = 50, REQUEST_TIMEOUT_MS = 10_000;
/** YouTube takes nothing longer for a Short. */
const SHORT_MAX_SECONDS = 180;

export function seconds(iso: string | undefined): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? "");
  if (!m) return null;
  const [d, h, min, s] = m.slice(1).map(v => Number(v ?? 0)) as [number, number, number, number];
  // A stream that is not over is reported as P0D.
  return d * 86_400 + h * 3600 + min * 60 + s || null;
}

export interface OwnVideos { shorts: ReadonlySet<string>; lessons: ReadonlySet<string> }
/** Google does not say what is a Short. We know it for the videos this app uploaded. */
export async function ownVideos(familyId: string): Promise<OwnVideos> {
  const [shorts, lessons] = await Promise.all([listDeckShorts(familyId, new Set()).catch(() => []), listStudioDeckVideos(familyId).catch(() => [])]);
  return {
    shorts: new Set(shorts.flatMap(r => r.short.youtube?.videoId ?? [])),
    lessons: new Set(lessons.flatMap(v => v.youtubeVideo ?? [])),
  };
}
const formatOf = (id: string, length: number | null, own: OwnVideos): VideoCard["format"] =>
  own.shorts.has(id) ? "short" : own.lessons.has(id) || (length ?? 0) > SHORT_MAX_SECONDS ? "long" : "unknown";

interface Item { id?: string; snippet?: { title?: string; publishedAt?: string; channelId?: string }; contentDetails?: { duration?: string } }

/** Titles are a courtesy: if a page of them fails, the numbers stay and the screen shows the video's id. */
export async function readCards(access: GrowthAccess, ids: string[], own: OwnVideos, { fetchImpl = fetch, signal }: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {}): Promise<VideoCard[]> {
  const pages = Array.from({ length: Math.ceil(ids.length / PAGE) }, (_, i) => ids.slice(i * PAGE, (i + 1) * PAGE));
  const answers = await Promise.all(pages.map(async page => {
    try {
      const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const res = await fetchImpl(`${API}?${new URLSearchParams({ part: "snippet,contentDetails", id: page.join(","), maxResults: String(PAGE) })}`,
        { headers: { authorization: `Bearer ${access.accessToken}` }, cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      return res.ok ? (await res.json() as { items?: Item[] }).items ?? [] : [];
    } catch { return []; }
  }));
  return answers.flat().flatMap(item => {
    if (item.snippet?.channelId !== access.channel.channelId) return [];
    const durationSeconds = seconds(item.contentDetails?.duration);
    const card = videoCardSchema.safeParse({ videoId: item.id, title: item.snippet.title, publishedAt: item.snippet.publishedAt, durationSeconds, format: formatOf(item.id ?? "", durationSeconds, own) });
    return card.success ? [card.data] : [];
  });
}
