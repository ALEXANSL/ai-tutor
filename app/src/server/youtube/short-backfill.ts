import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { getDeck, updateDeck, DECK_TYPE } from "@/server/decks/store";
import { scheduleDeck } from "@/server/decks/lesson-deck";
import { adultShortHour, adultShortWaitMs, backfillLessons, nextAdultShort, type WaitingShort } from "@/lib/youtube-short";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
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

/**
 * D-261: on 24.12 the channel reached YouTube's upload limit while the English course went up, and 12
 * finished Ukrainian Shorts gave up for good after 8 tries. Now one such Short a day is sent again, in
 * the evening: assembled anew from the same slides and voice (free), so it also gets today's «Підписатися»
 * button and its module's name. A Short stopped by the limit once more simply comes up on a later day.
 */
export async function releaseAdultShort(now = Date.now()) {
  const db = createServiceClient();
  const { data: families } = await db.from("jobs").select("family_id").eq("type", YOUTUBE_ADULT_SETTINGS_TYPE).returns<{ family_id: string }[]>();
  let released = 0;
  for (const { family_id: family } of families ?? []) {
    const settings = await getYouTubeSettings(family, "adult");
    if (!settings || settings.channelId !== ADULT_CHANNEL_ID || adultShortWaitMs(settings.shortUploads, now) > 0) continue;
    if (!adultShortHour(await getFamilyTimezone(forFamily(family)), now)) continue;
    const { data, error } = await db.from("jobs").select("id,title:payload->>title,language:payload->generated->course->>language,short:payload->short")
      .eq("family_id", family).eq("type", DECK_TYPE).eq("deck_card->youtube->>state", "ready").eq("payload->generated->course->>audience", "adult").returns<WaitingShort[]>();
    if (error) throw new Error(`waiting course shorts read failed: ${error.message}`);
    const next = nextAdultShort(data ?? []);
    if (!next) continue;
    const deck = await getDeck(family, next.id);
    if (!deck?.short || !shortPossible(deck)) continue;
    await updateDeck(family, next.id, deck, { short: { ...deck.short, state: "rendering", auto: true, youtube: null, error: undefined, at: new Date(now).toISOString() } });
    await scheduleDeck(family, next.id);
    released++;
  }
  return released;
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
  // D-261: after the first pass, one Short a day of those the upload limit stopped.
  const again = await releaseAdultShort().catch(e => { console.error(`course short release failed: ${(e as Error).message}`); return 0; });
  return queued + adult + again;
}
