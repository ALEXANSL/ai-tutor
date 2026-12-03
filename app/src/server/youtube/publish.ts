import "server-only";
import type { NarratedDeck, DeckYouTube } from "@/lib/narrated-deck";
import { videoDescription, videoTags, videoTitle } from "@/lib/youtube-metadata";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { getDeck, updateDeck } from "@/server/decks/store";
import { VIDEO_BUCKET, videoPath } from "@/server/decks/video";
import { addToPlaylist, removeFromPlaylist, setVideoPrivacy, uploadVideo, YouTubeError, youtubeAccessToken } from "./client";
import { currentGrade, getYouTubeSettings, openToken, type YouTubeSettings } from "./settings";
import { playlistSlot, subjectPlaylist } from "./channel";

/**
 * ADR-054: a published narrated lesson goes to the family's YouTube channel by
 * itself, in the subject's playlist. Runs as steps of the deck's own queue job
 * (`presentation.prepare`): upload first (saved at once, so a retry never
 * uploads twice), then the playlist. A re-rendered video (re-voiced lesson)
 * replaces the old one: the new file is uploaded and the old video is made
 * private (never deleted) and taken out of the playlist.
 */

/** True when this deck should (re)appear on YouTube now. */
export function youtubeUploadWanted(deck: NarratedDeck, settings: Pick<YouTubeSettings, "auto"> | null, manual = false) {
  if (!settings || (!settings.auto && !manual)) return false;
  if (deck.state !== "ready" || deck.video?.state !== "ready" || !deck.video.at) return false;
  if (deck.youtube?.state === "pending") return false;
  return manual || (deck.published && deck.youtube?.videoAt !== deck.video.at);
}

/** Patch that queues the upload; the caller saves it and schedules the deck job. A manual
 * repeat of an already uploaded video uploads it again and retires the old copy. */
export function youtubePending(deck: NarratedDeck): Pick<NarratedDeck, "youtube"> {
  const y = deck.youtube;
  const again = y?.state === "ready" && y.videoAt === deck.video?.at;
  return { youtube: { ...(y ?? {}), state: "pending", error: undefined, failures: 0, ...(again ? { videoAt: undefined } : {}) } };
}

async function subjectName(family: string, subjectId: string) {
  const { data } = await forFamily(family).select("subjects", "name_uk").eq("id", subjectId).maybeSingle<{ name_uk: string }>();
  return data?.name_uk?.trim() || null;
}

async function save(family: string, id: string, youtube: DeckYouTube) {
  const fresh = await getDeck(family, id);
  if (fresh) await updateDeck(family, id, fresh, { youtube });
}

const QUOTA_RETRY_SECONDS = 3 * 3600;
const RETRY_SECONDS = 10 * 60;

function failure(error: unknown, y: DeckYouTube): { youtube: DeckYouTube; delay?: number } {
  const failures = (y.failures ?? 0) + 1;
  const e = error instanceof YouTubeError ? error : null;
  if (e?.code === "revoked" || e?.code === "not_configured") {
    return { youtube: { ...y, state: "error", failures, error: "YouTube відключено або дозвіл відкликано. Підключіть канал знову в Налаштуваннях." } };
  }
  if (e?.code === "quota" && failures <= 8) {
    return { youtube: { ...y, failures, error: "Денний ліміт YouTube вичерпано. Автоматична спроба через 3 години." }, delay: QUOTA_RETRY_SECONDS };
  }
  if (failures <= 3) return { youtube: { ...y, failures, error: "Не вдалося викласти на YouTube. Автоматична спроба через 10 хвилин." }, delay: RETRY_SECONDS };
  return { youtube: { ...y, state: "error", failures, error: `Не вдалося викласти на YouTube. ${(error as Error).message}`.slice(0, 300) } };
}

export async function publishDeckToYouTube(family: string, id: string, deck: NarratedDeck) {
  const y: DeckYouTube = deck.youtube ?? { state: "pending" };
  try {
    const settings = await getYouTubeSettings(family);
    if (!settings) throw new YouTubeError("YouTube is not connected", "not_configured");
    const refresh = openToken(settings.token);
    if (!refresh) throw new YouTubeError("YouTube token cannot be read", "revoked");
    const access = await youtubeAccessToken(refresh);
    if (deck.video?.state !== "ready" || !deck.video.at) throw new Error("Відео уроку ще не готове.");
    const subject = await subjectName(family, deck.subjectId);
    const grade = await currentGrade(family);

    if (y.videoAt !== deck.video.at) {
      const file = await createServiceClient().storage.from(VIDEO_BUCKET).download(videoPath(family, id));
      if (file.error || !file.data) throw new Error("Не вдалося прочитати відео уроку.");
      const plan = deck.generated?.plan?.slides ?? [];
      const uploaded = await uploadVideo(access, new Uint8Array(await file.data.arrayBuffer()), {
        title: videoTitle(deck.title),
        description: videoDescription({ title: deck.title, subject, grade: grade, headings: plan.map(s => s.heading), takeaways: plan.map(s => s.takeaway) }),
        tags: videoTags(deck.title, subject, grade),
        privacy: settings.privacy,
      });
      const previous = y.videoId && y.videoId !== uploaded.videoId ? { videoId: y.videoId, playlistItemId: y.playlistItemId } : y.previous;
      await save(family, id, { ...y, state: "pending", videoId: uploaded.videoId, videoAt: deck.video.at, privacy: uploaded.privacy, playlistId: undefined, playlistItemId: undefined, previous, error: undefined, failures: 0 });
      return { requeue: true as const };
    }

    let playlistId = y.playlistId;
    let playlistItemId = y.playlistItemId;
    if (subject && y.videoId && !playlistItemId) {
      const add = async (pid: string) => { playlistItemId = await addToPlaylist(access, pid, y.videoId!); playlistId = pid; };
      const known = settings.playlists[playlistSlot(grade, deck.subjectId)];
      try {
        if (!known) throw new YouTubeError("no playlist yet", "not_found");
        await add(known);
      } catch (error) {
        if (!(error instanceof YouTubeError) || error.code !== "not_found") throw error;
        await add(await subjectPlaylist(access, family, settings, grade, deck.subjectId, subject));
      }
    }
    if (y.previous?.videoId) {
      // Best effort: the old version stays on the channel as private, never deleted.
      await setVideoPrivacy(access, y.previous.videoId, "private").catch(e => console.error(`youtube retire failed: ${(e as Error).message}`));
      if (y.previous.playlistItemId) await removeFromPlaylist(access, y.previous.playlistItemId).catch(() => undefined);
    }
    await save(family, id, { ...y, state: "ready", playlistId, playlistItemId, previous: undefined, error: undefined, failures: 0, at: new Date().toISOString() });
  } catch (error) {
    console.error(`youtube publish failed: ${(error as Error).message}`);
    const next = failure(error, y);
    await save(family, id, next.youtube);
    if (next.delay) return { requeue: true as const, delaySeconds: next.delay };
  }
}
