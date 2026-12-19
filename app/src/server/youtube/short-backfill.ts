import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { getDeck, updateDeck, DECK_TYPE } from "@/server/decks/store";
import { scheduleDeck } from "@/server/decks/lesson-deck";
import { backfillLessons } from "@/lib/youtube-short";
import { getYouTubeSettings, updateYouTubeSettings, YOUTUBE_ADULT_SETTINGS_TYPE, YOUTUBE_SETTINGS_TYPE } from "./settings";
import { ADULT_CHANNEL_ID } from "@/lib/adult-channel";
import { shortPossible, shortRequest } from "./short-store";

/**
 * D-214 (Alex 2026-12-17 «нарізати шортсів та викласти їх на ютюб, відео підбери сам… не до всіх
 * уроків»): once per family, the best-rated lessons already on the channel (the independent reviewer
 * passed them, facts ≥ 4) go to the team; it makes and uploads a Short only where a moment deserves it.
 * Raise the version to pick again. Runs from the 5-minute supervisor, so it starts right after a deploy.
 */
export const SHORTS_BACKFILL_VERSION = 1;
export const SHORTS_BACKFILL_CANDIDATES = 8;

type Row = { id: string; subjectId: string; verdict: string | null; scores: Record<string, number> | null; uploaded: string | null; adult: string | null; short: unknown };

/**
 * D-239 (Alex 2026-12-19 «до курсу наріж шортсів»): once per family, every Ukrainian course module
 * already on @AI-TUTOR-EDU goes to the team; it makes a Short only where a moment deserves it
 * (about one module in three). News issues never get one. Raise the version to pick again.
 */
export const ADULT_SHORTS_BACKFILL_VERSION = 1;

type AdultRow = { id: string; language: string | null; news: unknown; short: unknown };

async function backfillAdultShorts() {
  const db = createServiceClient();
  const { data: families } = await db.from("jobs").select("family_id,version:payload->shortsBackfill").eq("type", YOUTUBE_ADULT_SETTINGS_TYPE).returns<{ family_id: string; version: number | null }[]>();
  let queued = 0;
  for (const family of (families ?? []).filter(f => f.version !== ADULT_SHORTS_BACKFILL_VERSION)) {
    const settings = await getYouTubeSettings(family.family_id, "adult");
    if (!settings || settings.channelId !== ADULT_CHANNEL_ID) continue;
    const { data, error } = await db.from("jobs").select("id,language:payload->generated->course->>language,news:payload->generated->course->news,short:payload->short")
      .eq("family_id", family.family_id).eq("type", DECK_TYPE).eq("deck_card->>state", "ready").eq("deck_card->youtube->>state", "ready")
      .eq("payload->generated->course->>audience", "adult").returns<AdultRow[]>();
    // A failed read is tried again on the next supervisor run; done modules are skipped by `deck.short`.
    if (error) throw new Error(`adult shorts backfill read failed: ${error.message}`);
    for (const row of (data ?? []).filter(r => !r.language && !r.news && !r.short)) {
      const deck = await getDeck(family.family_id, row.id);
      if (!deck || deck.short || !shortPossible(deck) || deck.youtube?.state !== "ready") continue;
      await updateDeck(family.family_id, row.id, deck, { short: { ...shortRequest(deck, false).short, auto: true, backfill: true } });
      await scheduleDeck(family.family_id, row.id);
      queued++;
    }
    // Marked only after a full pass, so a failure halfway is picked up again on the next run.
    await updateYouTubeSettings(family.family_id, { shortsBackfill: ADULT_SHORTS_BACKFILL_VERSION }, "adult");
  }
  return queued;
}

export async function backfillShorts() {
  const adult = await backfillAdultShorts().catch(e => { console.error(`adult shorts backfill failed: ${(e as Error).message}`); return 0; });
  const db = createServiceClient();
  const { data: families } = await db.from("jobs").select("family_id,version:payload->shortsBackfill").eq("type", YOUTUBE_SETTINGS_TYPE).returns<{ family_id: string; version: number | null }[]>();
  let queued = 0;
  for (const family of (families ?? []).filter(f => f.version !== SHORTS_BACKFILL_VERSION)) {
    const settings = await getYouTubeSettings(family.family_id);
    if (!settings) continue;
    // Marked first: a crash halfway never queues the same lessons twice.
    await updateYouTubeSettings(family.family_id, { shortsBackfill: SHORTS_BACKFILL_VERSION });
    const { data } = await db.from("jobs").select("id,subjectId:deck_card->>subjectId,verdict:payload->youtube->quality->>verdict,scores:payload->youtube->quality->scores,uploaded:payload->youtube->>at,adult:payload->generated->course->>audience,short:payload->short")
      .eq("family_id", family.family_id).eq("type", DECK_TYPE).eq("deck_card->>state", "ready").eq("deck_card->youtube->>state", "ready").eq("deck_card->>digest", "false").returns<Row[]>();
    const lessons = (data ?? [])
      .filter(r => r.verdict === "publish" && !r.adult && !r.short && (r.scores?.facts ?? 0) >= 4)
      .map(r => ({ id: r.id, subjectId: r.subjectId, at: r.uploaded ?? "", score: Object.values(r.scores ?? {}).reduce((a, b) => a + b, 0) }));
    for (const lesson of backfillLessons(lessons, SHORTS_BACKFILL_CANDIDATES)) {
      const deck = await getDeck(family.family_id, lesson.id);
      if (!deck || deck.short || !shortPossible(deck) || deck.youtube?.state !== "ready") continue;
      await updateDeck(family.family_id, lesson.id, deck, { short: { ...shortRequest(deck, false).short, auto: true, backfill: true } });
      await scheduleDeck(family.family_id, lesson.id);
      queued++;
    }
  }
  return queued + adult;
}
