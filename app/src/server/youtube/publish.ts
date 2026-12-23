import "server-only";
import { isAdultDeck } from "@/lib/narrated-deck";
import type { NarratedDeck, DeckQuality, DeckYouTube } from "@/lib/narrated-deck";
import { missingPictures, qualityDecision } from "@/lib/youtube-quality";
import { checkLessonQuality } from "./quality";
import { solutionFixes } from "@/server/decks/math/solution-check";
import { checkAnswers } from "@/server/decks/math/check-answers";
import { writeVideoDescription } from "./describe";
import { playlistTitle, searchTitle, titleKey, videoDescription, videoTags, withChannelFooter, withChapters } from "@/lib/youtube-metadata";
import { withPlaylistLink } from "@/lib/deck-opening";
import { lessonChapters } from "./chapters";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";
import { DECK_TYPE, getDeck, updateDeck, type DeckCard } from "@/server/decks/store";
import { VIDEO_BUCKET, videoPath } from "@/server/decks/video";
import { addToPlaylist, quotaWaitText, removeFromPlaylist, setVideoPrivacy, uploadVideo, YouTubeError, youtubeAccessToken } from "./client";
import { currentGrade, getYouTubeSettings, openToken, updateYouTubeSettings, type YouTubeSettings } from "./settings";
import { dailyUploads, uploadWaitMs, waitNote, withUpload } from "@/lib/youtube-pacing";
import { playlistSlot, relinkDecks, subjectPlaylist } from "./channel";
import { authorPlaylist, rememberAuthorVideo } from "./digest";
import { applyCover } from "./covers";
import { shortPossible, shortRequest } from "./short-store";
import { digestDescription, digestTitle, type DigestLesson } from "@/lib/youtube-digest";
import { publishCourseModule } from "./course-publish";

/**
 * ADR-054: a published narrated lesson goes to the family's YouTube channel by
 * itself, in the subject's playlist. Runs as steps of the deck's own queue job
 * (`presentation.prepare`): upload first (saved at once, so a retry never
 * uploads twice), then the playlist. A re-rendered video (re-voiced lesson)
 * replaces the old one: the new file is uploaded and the old video is made
 * private (never deleted) and taken out of the playlist.
 * D-150: before the upload an independent reviewer checks the lesson. Wrong narration on a
 * few slides is fixed by itself (those slides are re-voiced, the video re-rendered and checked
 * again, once); anything else holds the lesson off the channel with the reasons shown.
 */

/** True when this deck should (re)appear on YouTube now. */
export function youtubeUploadWanted(deck: NarratedDeck, settings: Pick<YouTubeSettings, "auto"> | null, manual = false) {
  if (!settings || (!settings.auto && !manual)) return false;
  // D-203: adult course modules go to the adult channel (@AI-TUTOR-EDU, not connected yet), never to the children's one.
  if (isAdultDeck(deck)) return false;
  if (deck.state !== "ready" || deck.video?.state !== "ready" || !deck.video.at) return false;
  if (deck.youtube?.state === "pending") return false;
  return manual || (deck.published && deck.youtube?.videoAt !== deck.video.at);
}

/** Patch that queues the upload; the caller saves it and schedules the deck job. A manual
 * repeat of an already uploaded video uploads it again and retires the old copy. `override`:
 * the parent uploads a lesson the quality check held back. */
export function youtubePending(deck: NarratedDeck, override = false): Pick<NarratedDeck, "youtube"> {
  const y = deck.youtube;
  const again = y?.state === "ready" && y.videoAt === deck.video?.at;
  return { youtube: { ...(y ?? {}), state: "pending", error: undefined, failures: 0, override: override || undefined, ...(again ? { videoAt: undefined } : {}) } };
}

/** D-150: re-voice only the slides whose narration the reviewer corrected; the deck job then
 * records them, renders the video again and comes back here for a second check. */
async function fixNarration(family: string, id: string, fixes: { index: number; narration: string }[], youtube: DeckYouTube) {
  const fresh = await getDeck(family, id);
  if (!fresh) return;
  const byIndex = new Map(fixes.map(f => [f.index, f.narration]));
  const slides = fresh.slides.map((s, i) => byIndex.has(i) ? { ...s, narration: byIndex.get(i)!, ready: false } : s);
  const plan = fresh.generated?.plan;
  const generated = fresh.generated && plan
    ? { generated: { ...fresh.generated, plan: { ...plan, slides: plan.slides.map((s, i) => byIndex.has(i) ? { ...s, narration: byIndex.get(i)! } : s) } } }
    : {};
  await updateDeck(family, id, fresh, { state: "processing", error: "", retry: null, video: null, slides, ...generated, youtube });
}

async function subjectInfo(family: string, subjectId: string) {
  const { data } = await forFamily(family).select("subjects", "name_uk,kind").eq("id", subjectId).maybeSingle<{ name_uk: string; kind?: string | null }>();
  return { name: data?.name_uk?.trim() || null, course: data?.kind === "course" };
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
    return { youtube: { ...y, state: "error", failures, error: "YouTube відключено або дозвіл відкликано. Підключіть канал знову в Майстерні YouTube." } };
  }
  if (e?.code === "quota" && failures <= 8) {
    return { youtube: { ...y, failures, error: quotaWaitText(error) }, delay: QUOTA_RETRY_SECONDS };
  }
  if (failures <= 3) return { youtube: { ...y, failures, error: "Не вдалося викласти на YouTube. Автоматична спроба через 10 хвилин." }, delay: RETRY_SECONDS };
  return { youtube: { ...y, state: "error", failures, error: `Не вдалося викласти на YouTube. ${(error as Error).message}`.slice(0, 300) } };
}

export async function publishDeckToYouTube(family: string, id: string, deck: NarratedDeck) {
  const y: DeckYouTube = deck.youtube ?? { state: "pending" };
  try {
    // D-203: the last guard: an adult course module is never uploaded to the children's channel.
    // D-228: it goes to the adult courses channel instead.
    if (isAdultDeck(deck)) return await publishCourseModule(family, id, deck, y);
    const settings = await getYouTubeSettings(family);
    if (!settings) throw new YouTubeError("YouTube is not connected", "not_configured");
    const refresh = openToken(settings.token);
    if (!refresh) throw new YouTubeError("YouTube token cannot be read", "revoked");
    const access = await youtubeAccessToken(refresh);
    if (deck.video?.state !== "ready" || !deck.video.at) throw new Error("Відео уроку ще не готове.");
    // A course outside the school timetable (or a standalone course deck) goes without a grade:
    // its own playlist in «Пізнавальні курси», not «Предмет · N клас».
    const info = await subjectInfo(family, deck.subjectId);
    const subject = info.name;
    const grade = info.course || deck.generated?.standaloneCourse ? null : await currentGrade(family);

    // D-162: «Від автора» is the parent's own short video, not a lesson: no lesson check, its own
    // playlist, not marked "for kids" so families can leave wishes in the comments.
    if (deck.digest) return await publishAuthorVideo(family, id, deck, y, access, settings);
    if (y.videoAt !== deck.video.at && !y.override) {
      // D-172: a lesson whose pictures failed waits for «Перемалювати ілюстрації»; the new video is checked then.
      const pictures = missingPictures(deck.generated?.plan?.slides ?? []);
      if (pictures.hold) {
        const reason = `Без картинок ${pictures.missing} із ${pictures.planned} слайдів: сервіс зображень не відповів. Після «Перемалювати ілюстрації» урок перевіриться й викладеться сам.`;
        await save(family, id, { ...y, state: "held", failures: 0, error: undefined,
          quality: { videoAt: deck.video.at, verdict: "hold", summary: reason, scores: {}, issues: [], reasons: [reason], model: "code", at: new Date().toISOString() } });
        return;
      }
      // D-180 check_answers: a maths lesson with a number the code computes as wrong never goes to the
      // channel (the brainstorm's "zero maths errors"); the parent sees the lines on the lesson page.
      const wrongNumbers = deck.generated?.math ? checkAnswers(deck.generated.plan?.slides ?? []) : [];
      if (wrongNumbers.length) {
        const reason = `Програма знайшла неправильні числа (${wrongNumbers.length}): ${wrongNumbers.slice(0, 3).map(w => `слайд ${w.slide}: ${w.problem}`).join("; ")}. Після «Переробити командою» урок перевіриться знову.`.slice(0, 600);
        await save(family, id, { ...y, state: "held", failures: 0, error: undefined,
          quality: { videoAt: deck.video.at, verdict: "hold", summary: reason, scores: {}, issues: wrongNumbers.map(w => ({ slide: w.slide, severity: "critical" as const, problem: w.problem.slice(0, 300) })).slice(0, 20), reasons: [reason], model: "code", at: new Date().toISOString() } });
        return;
      }
      // #414: a maths lesson whose worked solution is still missing after the editor waits here too;
      // the lesson itself is ready in the app.
      const unsolved = deck.generated?.math ? solutionFixes(deck.generated.plan?.slides ?? [], deck.generated.math) : [];
      if (unsolved.length) {
        const reason = `На дошці бракує повного розв’язання (${unsolved.length}): ${unsolved.slice(0, 3).map(w => `слайд ${w.slide}: ${w.problem}`).join("; ")} Після «Переробити командою» урок перевіриться знову.`.slice(0, 600);
        await save(family, id, { ...y, state: "held", failures: 0, error: undefined,
          quality: { videoAt: deck.video.at, verdict: "hold", summary: reason, scores: {}, issues: unsolved.map(w => ({ slide: w.slide, severity: "critical" as const, problem: w.problem.slice(0, 300) })).slice(0, 20), reasons: [reason], model: "code", at: new Date().toISOString() } });
        return;
      }
      if (y.quality?.videoAt !== deck.video.at) {
        const { quality, model } = await checkLessonQuality(family, id, deck, { subject, grade });
        const decision = qualityDecision(quality, deck.slides.length, y.autoFixes ?? 0);
        const record: DeckQuality = {
          videoAt: deck.video.at, verdict: decision.action, summary: quality.summary.slice(0, 600), scores: quality.scores,
          issues: quality.issues.map(i => ({ slide: i.slide, severity: i.severity, problem: i.problem.slice(0, 300) })).slice(0, 20),
          ...(decision.action === "hold" ? { reasons: decision.reasons } : {}), model, at: new Date().toISOString(),
        };
        // Alex 2026-12-05: a lesson published to the child is ready. The reviewer's remarks are
        // shown to the parent (lesson page and Settings), but they never keep it off the channel.
        if (decision.action === "publish" || (decision.action === "hold" && deck.published)) {
          await save(family, id, { ...y, quality: record, failures: 0, error: undefined });
          return { requeue: true as const };
        }
        if (decision.action === "fix") {
          await fixNarration(family, id, decision.fixes, { ...y, state: "held", quality: record, autoFixes: (y.autoFixes ?? 0) + 1, failures: 0, error: undefined });
          return { requeue: true as const };
        }
        await save(family, id, { ...y, state: "held", quality: record, failures: 0, error: undefined });
        return;
      }
      if (y.quality.verdict !== "publish" && !deck.published) {
        await save(family, id, { ...y, state: "held", failures: 0, error: undefined });
        return;
      }
    }
    if (y.videoAt !== deck.video.at) {
      // D-192: a new lesson waits its turn (a few a day, the channel gets something new every day).
      // A new version of a lesson already on the channel replaces it at once.
      if (!y.videoId) {
        const cap = dailyUploads(settings.dailyUploads);
        const wait = uploadWaitMs(settings.uploads, Date.now(), cap);
        if (wait > 0) {
          await save(family, id, { ...y, error: waitNote(wait, await getFamilyTimezone(forFamily(family)), Date.now(), cap), failures: 0 });
          return { requeue: true as const, delaySeconds: Math.ceil(wait / 1000) };
        }
      }
      const file = await createServiceClient().storage.from(VIDEO_BUCKET).download(videoPath(family, id));
      if (file.error || !file.data) throw new Error("Не вдалося прочитати відео уроку.");
      const plan = deck.generated?.plan?.slides ?? [];
      // D-151: a rich description from the lesson itself; the plain template if the writer fails.
      const written = await writeVideoDescription(family, { title: deck.title, subject, grade, deck, ref: id }).catch(e => {
        console.error(`youtube description writer failed: ${(e as Error).message}`);
        return null;
      });
      // D-176: a link to the subject's playlist when it is already on the channel (else the nightly keeper adds it).
      const knownList = subject ? settings.playlists[playlistSlot(grade, deck.subjectId)] : undefined;
      const withPlaylist = (text: string) => knownList && subject ? withPlaylistLink(text, knownList, playlistTitle(subject, grade)) : text;
      const uploaded = await uploadVideo(access, new Uint8Array(await file.data.arrayBuffer()), {
        title: searchTitle(written?.title ?? deck.title, subject, grade),
        // D-164: chapters from the slide headings, so YouTube shows the parts of the lesson.
        description: withPlaylist(withChannelFooter(withChapters(written?.description ?? videoDescription({ title: deck.title, subject, grade: grade, headings: plan.map(s => s.heading), takeaways: plan.map(s => s.takeaway) }), await lessonChapters(family, id, deck)))),
        tags: videoTags(deck.title, subject, grade, written?.tags),
        privacy: settings.privacy,
      });
      if (!y.videoId) await updateYouTubeSettings(family, { uploads: withUpload((await getYouTubeSettings(family))?.uploads) });
      // One lesson, one video: another version of this topic already on the channel becomes
      // private (never deleted) and its lesson now points at the new video.
      const key = titleKey(deck.title);
      const { data: siblings } = await forFamily(family).select("jobs", "id,payload:deck_card").eq("type", DECK_TYPE).neq("id", id).returns<{ id: string; payload: DeckCard }[]>();
      const twins = [...new Set((siblings ?? []).filter(r => r.payload.youtube?.videoId && titleKey(r.payload.title) === key).map(r => r.payload.youtube!.videoId!))]
        .filter(v => v !== uploaded.videoId && v !== y.videoId);
      for (const twin of twins) {
        await setVideoPrivacy(access, twin, "private").catch(e => console.error(`youtube twin retire failed: ${(e as Error).message}`));
        if (uploaded.videoId) await relinkDecks(family, twin, uploaded.videoId).catch(() => undefined);
      }
      // D-163: the brand cover of the subject (best effort, never stops the upload).
      if (uploaded.videoId) await applyCover(family, access, uploaded.videoId, { title: written?.title ?? deck.title, subject, grade, deck });
      const previous = y.videoId && y.videoId !== uploaded.videoId ? { videoId: y.videoId, playlistItemId: y.playlistItemId } : y.previous;
      await save(family, id, { ...y, state: "pending", override: undefined, videoId: uploaded.videoId, videoAt: deck.video.at, privacy: uploaded.privacy, playlistId: undefined, playlistItemId: undefined, previous, error: undefined, failures: 0 });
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
    // D-214 (Alex 2026-12-17): with the lesson on the channel, the team decides whether a moment of it
    // deserves a Short; if so the Short is made and uploaded by itself, linking to this video.
    if (settings.autoShorts !== false && !deck.short) {
      const fresh = await getDeck(family, id);
      if (fresh && !fresh.short && shortPossible(fresh)) {
        await updateDeck(family, id, fresh, { short: { ...shortRequest(fresh, false).short, auto: true } });
        return { requeue: true as const };
      }
    }
  } catch (error) {
    console.error(`youtube publish failed: ${(error as Error).message}`);
    const next = failure(error, y);
    await save(family, id, next.youtube);
    if (next.delay) return { requeue: true as const, delaySeconds: next.delay };
  }
}

async function publishAuthorVideo(family: string, id: string, deck: NarratedDeck, y: DeckYouTube, access: string, settings: YouTubeSettings) {
  const digest = deck.digest!;
  let videoId = y.videoAt === deck.video!.at ? y.videoId : undefined;
  if (!videoId) {
    const file = await createServiceClient().storage.from(VIDEO_BUCKET).download(videoPath(family, id));
    if (file.error || !file.data) throw new Error("Не вдалося прочитати відео ролика.");
    const { data: lessons } = await forFamily(family).select("jobs", "id,payload").eq("type", DECK_TYPE).in("id", digest.lessons).returns<{ id: string; payload: NarratedDeck }[]>();
    const { data: subjects } = await forFamily(family).select("subjects", "id,name_uk").returns<{ id: string; name_uk: string }[]>();
    const name = new Map((subjects ?? []).map(s => [s.id, s.name_uk]));
    const listed: DigestLesson[] = digest.lessons.flatMap((lessonId, i) => {
      const row = (lessons ?? []).find(r => r.id === lessonId);
      const video = row?.payload.youtube?.videoId ?? digest.videos[i];
      return row && video ? [{ id: lessonId, title: row.payload.title, subject: name.get(row.payload.subjectId) ?? null, videoId: video }] : [];
    });
    const script = { title: digest.title, intro: digest.intro, briefs: digest.briefs, outro: "" };
    const uploaded = await uploadVideo(access, new Uint8Array(await file.data.arrayBuffer()), {
      title: digestTitle(script),
      description: digestDescription(listed, script),
      tags: ["ШІ-Репетитор", "нові уроки", "відеоуроки українською", "уроки для дітей", "українська школа за кордоном"],
      privacy: settings.privacy, forKids: false,
    });
    videoId = uploaded.videoId;
    await save(family, id, { ...y, state: "pending", videoId, videoAt: deck.video!.at, privacy: uploaded.privacy, error: undefined, failures: 0 });
    await rememberAuthorVideo(family, videoId);
    const first = (lessons ?? []).find(r => r.id === digest.lessons[0])?.payload;
    await applyCover(family, access, videoId, { title: digest.title, subject: null, grade: null, deck: first, chip: "Від автора · нові уроки" });
  }
  const playlistId = y.playlistId ?? await authorPlaylist(access, family, (await getYouTubeSettings(family)) ?? settings);
  const playlistItemId = y.playlistItemId ?? await addToPlaylist(access, playlistId, videoId);
  await save(family, id, { ...y, state: "ready", videoId, videoAt: deck.video!.at, playlistId, playlistItemId, error: undefined, failures: 0, at: new Date().toISOString() });
}
