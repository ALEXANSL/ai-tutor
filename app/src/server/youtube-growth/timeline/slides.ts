import "server-only";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import type { Kind, Timeline } from "@/lib/youtube-growth/contracts";
import { getDeck } from "@/server/decks/store";
import { VIDEO_BUCKET, videoPath } from "@/server/decks/video";
import { createServiceClient } from "@/server/supabase/clients";
import { recentCatalog } from "../catalog/known";
import { slideStarts } from "./mp4";

/** The table of frames is at the start of our files (+faststart). Half an hour of video needs less than one megabyte. */
const HEAD_BYTES = 4 * 1024 * 1024;
const LENGTH_TOLERANCE_SECONDS = 1;

async function headOf(familyId: string, deckId: string, fetchImpl: typeof fetch): Promise<Uint8Array | null> {
  const { data } = await createServiceClient().storage.from(VIDEO_BUCKET).createSignedUrl(videoPath(familyId, deckId), 60);
  if (!data?.signedUrl) return null;
  const res = await fetchImpl(data.signedUrl, { headers: { range: `bytes=0-${HEAD_BYTES - 1}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  // A storage that ignores the range would send the whole video.
  if (res.status !== 206) { await res.body?.cancel(); return null; }
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * The slides of a published video. The file in our storage counts only while it is the one that was
 * uploaded: the same render date and YouTube's own length. Otherwise there are no slides, never a guess.
 */
export async function readTimeline(familyId: string, kind: Kind, videoId: string, durationSeconds: number | null, fetchImpl: typeof fetch = fetch): Promise<Timeline> {
  const none = (why: Extract<Timeline, { state: "none" }>["why"]): Timeline => ({ state: "none", why });
  if (!GROWTH_FLAGS.timeline) return none("off");
  try {
    const catalog = await recentCatalog(familyId), video = catalog.videos.get(videoId);
    if (video?.kind !== kind) return none("not_ours");
    if (video.format === "short" || !catalog.lessons.has(video.jobId)) return none("no_slides");
    const deck = await getDeck(familyId, video.jobId);
    if (!deck || deck.youtube?.videoId !== videoId || deck.video?.state !== "ready" || !deck.video.at || deck.youtube.videoAt !== deck.video.at) return none("replaced");
    if (durationSeconds === null) return none("unknown_length");
    const head = await headOf(familyId, video.jobId, fetchImpl), found = head && slideStarts(head, deck.slides.length);
    if (!found) return none("unreadable");
    if (Math.abs(found.duration - durationSeconds) > LENGTH_TOLERANCE_SECONDS) return none("other_length");
    const plan = deck.generated?.plan?.slides ?? [];
    return { state: "ok", durationMs: Math.round(found.duration * 1000), slides: found.starts.map((s, i) => ({ startMs: Math.round(s * 1000), heading: plan[i]?.heading?.trim().slice(0, 300) || null })) };
  } catch (e) { console.error("youtube growth: slides", { errorType: e instanceof Error ? e.name : "unknown" }); return none("failed"); }
}
