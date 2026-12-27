import "server-only";
import { isAdultDeck } from "@/lib/narrated-deck";
import { createServiceClient } from "@/server/supabase/clients";
import { DECK_TYPE, getDeck, updateDeck, type DeckCard } from "@/server/decks/store";
import { scheduleDeck } from "@/server/decks/lesson-deck";
import { forFamily } from "@/server/db/family-scope";
import { matchLesson, titleKey } from "@/lib/youtube-metadata";
import { myUploads, YouTubeError, youtubeAccessToken } from "./client";
import { youtubePending } from "./publish";
import { tidyChannel, type TidyReport } from "./channel";
import { planAuthorDigest } from "./digest";
import { setHandCovers } from "./hand-covers";
import { setUpAdultChannel } from "./adult-channel";
import { seriesUploadRunning, uploadSeriesVideos } from "./series-upload";
import { currentGrade, getYouTubeSettings, openToken, updateYouTubeSettings, YOUTUBE_SETTINGS_TYPE } from "./settings";

/**
 * D-150: the channel keeper. Alex (2026-12-03) should never press "Навести порядок":
 * the same tidy-up runs by itself right after the channel is connected and every night
 * from the daily cron, and its last result is saved for the Settings panel.
 * Text and marks only: nothing is deleted, privacy stays as the parent set it.
 */
export interface ChannelUpkeep { at: string; report?: TidyReport; error?: string }

/** Recorded with each audit (Alex 2026-12-03: "audit the finished video lessons, the ones fit
 * for publishing can be published"); the audit itself now runs on every keeper run. */
export const LESSON_AUDIT_VERSION = 1;

/** Lessons whose video was made in this window were reviewed by the parent himself (Kyiv day 2026-12-04). */
export const PARENT_APPROVED = { from: "2026-12-03T22:00:00Z", to: "2026-12-05T12:00:00Z" };

/** Tidying stops starting new rewrites after this long, so uploads and the job queue get their turn. */
const TIDY_BUDGET_MS = 120_000;

/**
 * D-150: every finished video lesson that is not on the channel yet goes through the
 * independent quality check; the ones that pass are uploaded, the rest are held with the
 * reasons on the lesson page. A lesson the parent already uploaded by hand is linked to its
 * video instead of being uploaded twice. Each lesson runs as its own deck job (quota-safe).
 */
export async function auditLessonsForYouTube(familyId: string, access: string) {
  const uploads = await myUploads(access);
  // D-191: the list reads the small `deck_card` summary; a whole deck is read only lesson by lesson below.
  const { data } = await forFamily(familyId).select("jobs", "id,payload:deck_card").eq("type", DECK_TYPE).eq("deck_card->>state", "ready").returns<{ id: string; payload: DeckCard }[]>();
  const result = { queued: 0, linked: 0, approved: 0 };
  // D-211: Shorts are never linked as a hand-uploaded copy of a lesson.
  const taken = new Set([...(data ?? []).map(r => r.payload.youtube?.videoId).filter(Boolean), ...((await getYouTubeSettings(familyId))?.shorts ?? [])]);
  // Two versions of one topic: only the newest goes to the channel (Alex saw doubles on 2026-12-04).
  const rows = [...data ?? []].filter(r => !r.payload.digest).sort((a, b) => (b.payload.video?.at ?? "").localeCompare(a.payload.video?.at ?? ""));
  const sent = new Map((data ?? []).filter(r => !r.payload.digest && (r.payload.youtube?.videoId || r.payload.youtube?.state === "pending")).map(r => [titleKey(r.payload.title), r.id]));
  for (const row of rows) {
    const deck = await getDeck(familyId, row.id);
    const at = deck?.video?.state === "ready" ? deck.video.at : undefined;
    // D-203: adult course modules never go to the children's channel.
    if (!deck || deck.state !== "ready" || !at || !deck.slides.length || isAdultDeck(deck)) continue;
    const y = deck.youtube;
    if (y?.state === "pending" || y?.videoAt === at) continue;
    // Alex 2026-12-05 watched the lessons he made on 2026-12-04 himself ("вони нормальної
    // якості"): the ones the check held back go up as his "upload anyway".
    if (y?.state === "held" && !y.override && (deck.published || (at >= PARENT_APPROVED.from && at < PARENT_APPROVED.to))) {
      await updateDeck(familyId, row.id, deck, youtubePending(deck, true));
      await scheduleDeck(familyId, row.id);
      result.approved++;
      continue;
    }
    if (y?.quality?.videoAt === at) continue;
    // A hand-uploaded copy is uploaded after its video was made; an older video of a similar
    // topic is another lesson (titles now share the "| Історія N клас" tail).
    const own = !y?.videoId ? uploads.find(v => !taken.has(v.id) && (v.snippet.publishedAt ?? "") >= at && matchLesson(titleKey(v.snippet.title), [{ title: titleKey(deck.title) }])) : undefined;
    if (own) {
      await updateDeck(familyId, row.id, deck, { youtube: { state: "ready", videoId: own.id, videoAt: at, at: new Date().toISOString() } });
      taken.add(own.id);
      result.linked++;
      continue;
    }
    const owner = sent.get(titleKey(deck.title));
    if (owner && owner !== row.id) continue;
    sent.set(titleKey(deck.title), row.id);
    await updateDeck(familyId, row.id, deck, youtubePending(deck));
    await scheduleDeck(familyId, row.id);
    result.queued++;
  }
  return result;
}

function reason(error: unknown) {
  const code = error instanceof YouTubeError ? error.code : null;
  if (code === "quota") return "YouTube тимчасово обмежив кількість змін на сьогодні. Наступна спроба завтра вночі.";
  if (code === "revoked" || code === "not_configured") return "Доступ до YouTube втрачено. Підключіть канал знову.";
  return `Не вдалося навести порядок: ${(error as Error).message}`.slice(0, 240);
}

/** Tidies one family's channel and saves the result; never throws. */
export async function keepChannelTidy(familyId: string): Promise<ChannelUpkeep | null> {
  const settings = await getYouTubeSettings(familyId).catch(() => null);
  if (!settings) return null;
  let upkeep: ChannelUpkeep;
  try {
    const refresh = openToken(settings.token);
    if (!refresh) throw new YouTubeError("YouTube token cannot be read", "revoked");
    const access = await youtubeAccessToken(refresh);
    // New lessons first (Alex 2026-12-05: none went up on the night of 2026-12-05 because the long
    // tidy-up ran first and the night run ended before the lessons were checked). Every run: each
    // finished video lesson not on the channel yet is checked and, if it passes, uploaded,
    // whether or not it was published to the child. Already checked videos are skipped.
    const audit = await auditLessonsForYouTube(familyId, access).catch(error => {
      console.error(`youtube lesson audit failed: ${(error as Error).message}`);
      return { queued: 0, linked: 0, approved: 0, error: (error as Error).message.slice(0, 200) };
    });
    await updateYouTubeSettings(familyId, { audit: { version: LESSON_AUDIT_VERSION, at: new Date().toISOString(), ...audit } });
    // D-171b: only episodes the parent approved one by one (e.g. after a quota stop); never with auto-publish off.
    if (settings.auto !== false && !await seriesUploadRunning(familyId)) await uploadSeriesVideos(familyId, { access, settings, budgetMs: 60_000, max: 2 }).catch(e => console.error(`series uploads failed: ${(e as Error).message}`));
    const report = await tidyChannel(access, familyId, (await getYouTubeSettings(familyId)) ?? settings, await currentGrade(familyId), Date.now() + TIDY_BUDGET_MS);
    upkeep = { at: new Date().toISOString(), report };
    // D-162: once new lessons are on the channel, a short «Від автора» video about them.
    await planAuthorDigest(familyId, access).catch(e => console.error(`author digest failed: ${(e as Error).message}`));
  } catch (error) {
    console.error(`youtube upkeep failed: ${(error as Error).message}`);
    upkeep = { at: new Date().toISOString(), error: reason(error) };
  }
  await updateYouTubeSettings(familyId, { upkeep }).catch(e => console.error(`youtube upkeep not saved: ${(e as Error).message}`));
  return upkeep;
}

/** Daily cron: every family with a connected channel. */
export async function keepAllChannelsTidy() {
  const { data } = await createServiceClient().from("jobs").select("family_id").eq("type", YOUTUBE_SETTINGS_TYPE).returns<{ family_id: string }[]>();
  for (const row of data ?? []) {
    await keepChannelTidy(row.family_id);
    // D-257: a new version of the adult channel's texts reaches it with no upload waiting and no button
    // (does nothing while the applied version is current; no adult connection, nothing at all).
    await setUpAdultChannel(row.family_id).catch(e => console.error(`adult channel setup failed: ${(e as Error).message}`));
    // D-261: new covers for videos that are shown a lot and rarely opened (once each).
    for (const kind of ["kids", "adult"] as const) await setHandCovers(row.family_id, kind).catch(e => console.error(`hand covers failed: ${(e as Error).message}`));
  }
}

export interface ChannelLessons { onChannel: number; checking: number; held: { id: string; title: string }[]; remarks: { id: string; title: string }[]; passed: number }

/** For the Settings panel: where each finished lesson stands on the way to the channel. */
export async function channelLessons(familyId: string): Promise<ChannelLessons> {
  // D-191: the small `deck_card` summary instead of every whole deck.
  const { data } = await forFamily(familyId).select("jobs", "id,title:deck_card->>title,state:deck_card->>state,digest:deck_card->>digest,y:deck_card->youtube")
    .eq("type", DECK_TYPE).returns<{ id: string; title: string; state: string; digest: string; y: { state: string | null; videoId: string | null; verdict: string | null } | null }[]>();
  const out: ChannelLessons = { onChannel: 0, checking: 0, held: [], remarks: [], passed: 0 };
  for (const { id, title, state, digest, y } of data ?? []) {
    if (!y?.state || digest === "true") continue;
    if (y.state === "ready" && y.videoId) out.onChannel++;
    else if (y.state === "held" && state === "ready") out.held.push({ id, title });
    else if (y.state === "pending" || y.state === "held") out.checking++;
    if (y.verdict === "publish") out.passed++;
    else if (y.state === "ready" && y.videoId && y.verdict === "hold") out.remarks.push({ id, title });
  }
  return out;
}
