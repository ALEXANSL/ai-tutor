import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { getYouTubeSettings, updateYouTubeSettings, YOUTUBE_SETTINGS_TYPE } from "@/server/youtube/settings";
import { DECK_TYPE, getDeck, updateDeck } from "./store";
import { scheduleDeck } from "./lesson-deck";
import { PAUSE_RECHECK_VERSION } from "./video-args";

/**
 * D-245 (Alex 2026-12-20 «глухі паузи між слайдами, секунд по 10»): lesson videos rendered before the
 * pause fix are rendered once more with it. The render is free (no AI). A video in which long quiet
 * pauses were actually cut replaces its YouTube copy (the old one turns private, as for any new
 * version); one without them keeps its date and is not uploaded again. A few at a time, so new
 * lessons and the daily YouTube quota are not crowded out. Raise the version to check again.
 */
/** MP4s made from this moment on already have the fix. */
export const PAUSE_FIX_AT = "2026-12-20T12:00:00Z";
const AT_ONCE = 2;

type Row = { id: string; videoAt: string | null; recheckOf: string | null; rechecked: number | null; videoState: string | null; audience: string | null };

export async function recheckOldVideoPauses() {
  const db = createServiceClient();
  const { data: families } = await db.from("jobs").select("family_id,version:payload->pauseRecheck").eq("type", YOUTUBE_SETTINGS_TYPE).returns<{ family_id: string; version: number | null }[]>();
  let queued = 0;
  for (const family of (families ?? []).filter(f => f.version !== PAUSE_RECHECK_VERSION)) {
    if (!(await getYouTubeSettings(family.family_id))) continue;
    const { data, error } = await db.from("jobs")
      .select("id,videoAt:payload->video->>at,recheckOf:payload->video->>recheckOf,rechecked:payload->video->rechecked,videoState:payload->video->>state,audience:payload->generated->course->>audience")
      .eq("family_id", family.family_id).eq("type", DECK_TYPE).eq("deck_card->>state", "ready").eq("deck_card->youtube->>state", "ready").eq("deck_card->>digest", "false")
      .returns<Row[]>();
    if (error) throw new Error(`pause recheck read failed: ${error.message}`);
    // Children's lessons only: the adult channel's modules were all voiced by ElevenLabs.
    const rows = (data ?? []).filter(r => !r.audience);
    const running = rows.filter(r => r.recheckOf && r.videoState === "pending").length;
    const todo = rows.filter(r => r.videoState === "ready" && r.videoAt && r.videoAt < PAUSE_FIX_AT && r.rechecked !== PAUSE_RECHECK_VERSION && !r.recheckOf);
    if (!todo.length && !running) {
      await updateYouTubeSettings(family.family_id, { pauseRecheck: PAUSE_RECHECK_VERSION });
      continue;
    }
    for (const row of todo.slice(0, Math.max(0, AT_ONCE - running))) {
      const deck = await getDeck(family.family_id, row.id);
      if (!deck || deck.state !== "ready" || deck.video?.state !== "ready" || !deck.video.at) continue;
      await updateDeck(family.family_id, row.id, deck, { video: { ...deck.video, state: "pending", runId: undefined, rendered: 0, trimmed: 0, recheckOf: deck.video.at } });
      await scheduleDeck(family.family_id, row.id);
      queued++;
    }
  }
  return queued;
}
