import "server-only";
import type { DeckYouTube, NarratedDeck } from "@/lib/narrated-deck";
import { isAdultDeck, isEnglishDeck, isNewsDeck } from "@/lib/narrated-deck";
import { NEWS_COURSE_KEY, NEWS_PLAYLIST_ABOUT, NEWS_PLAYLIST_TITLE, newsDescription, newsLinks, newsTags } from "@/lib/ai-news";
import { readNewsIssue } from "@/server/news/store";
import { captionsSrt, moduleDescription, withModuleChapters, moduleTags } from "@/lib/course-youtube";
import { withChapters } from "@/lib/youtube-metadata";
import { createServiceClient } from "@/server/supabase/clients";
import { getDeck, updateDeck } from "@/server/decks/store";
import { gateVerdict } from "@/lib/release-gate";
import { auditStep } from "@/server/decks/audit";
import { scheduleDeck, studioDeckId } from "@/server/decks/lesson-deck";
import { VIDEO_BUCKET, videoPath } from "@/server/decks/video";
import { SLIDE_PAUSE_SECONDS } from "@/server/decks/video-args";
import { readStudioProject } from "@/server/studio/store";
import { shortPossible, shortRequest } from "./short-store";
import { addToPlaylist, createPlaylist, describePlaylist, longUploadsAllowed, setThumbnail, uploadCaptions, uploadVideo, YouTubeError, youtubeAccessToken } from "./client";
import { getYouTubeSettings, openToken, updateYouTubeSettings, type YouTubeSettings } from "./settings";
import { lessonChapters, slideSeconds } from "./chapters";
import { lessonThumbnail } from "./thumbnail";
import { loadDeckImage } from "@/server/decks/visuals";
import { ADULT_CHANNEL_ID, coursePlaylistAbout, moduleVideoTitle } from "@/lib/adult-channel";
import { setAdultTrailerOnce, setUpAdultChannel } from "./adult-channel";

/**
 * D-228 (Alex 2026-12-18): adult course modules go to the adult courses channel (@AI-TUTOR-EDU), never
 * to the children's one. The parent puts a whole course in line from its page; modules then go up one
 * after another in course order (YouTube and the playlist keep that order), each with our own
 * subtitles, chapters and the requests from its slides in the description. A module whose video is
 * not ready yet waits at the head of the line and goes up as soon as its MP4 is rendered.
 */

const NOT_VERIFIED = "Канал AI-TUTOR-EDU ще не підтверджений, а без цього YouTube не приймає відео довші за 15 хвилин. Підтверди канал на youtube.com/verify і натисни «Викласти курс на YouTube» ще раз.";

/**
 * D-242 (Alex 2026-12-19: the button answered 403 at night): when the day's YouTube quota is spent, the
 * verification check itself is refused. The course still goes in line: each upload checks the channel
 * again and waits for the quota (automatic retry every 3 hours), so the parent presses the button once.
 */
async function verifiedOrQuotaOut(access: string) {
  try {
    return await longUploadsAllowed(access);
  } catch (error) {
    if (error instanceof YouTubeError && error.code === "quota") return true;
    throw error;
  }
}

type Course = NonNullable<YouTubeSettings["courses"]>[string];

const courseOf = (settings: YouTubeSettings | null, id: string): [string, Course] | undefined =>
  Object.entries(settings?.courses ?? {}).find(([, course]) => course.queue.includes(id));

/** True when this adult module is first in its course's line and its video is ready to go up. */
export async function courseUploadDue(family: string, deck: NarratedDeck & { id?: string }, id: string) {
  if (!isAdultDeck(deck) || deck.state !== "ready" || deck.video?.state !== "ready" || !deck.video.at) return false;
  if (deck.youtube?.state === "pending" || (deck.youtube?.state === "ready" && deck.youtube.videoAt === deck.video.at)) return false;
  const settings = await getYouTubeSettings(family, "adult").catch(() => null);
  return courseOf(settings, id)?.[1].queue[0] === id;
}

function pending(deck: NarratedDeck): Pick<NarratedDeck, "youtube"> {
  const y = deck.youtube;
  // A new video of a module already on the channel is uploaded as a new video (the old one stays, the parent decides).
  return { youtube: { ...(y ?? {}), state: "pending", error: undefined, failures: 0, ...(y?.videoAt === deck.video?.at ? {} : { videoId: undefined, playlistItemId: undefined, captions: undefined }) } };
}

/** Starts the head of a course's line when its video is ready (else it starts when the video is rendered). */
async function startHead(family: string, course: Course) {
  const head = course.queue[0];
  if (!head) return false;
  const deck = await getDeck(family, head);
  if (!deck || !(await courseUploadDue(family, deck, head))) return false;
  await updateDeck(family, head, deck, pending(deck));
  await scheduleDeck(family, head);
  return true;
}

/**
 * Puts the course's ready-or-coming modules in line for the adult channel, in module order. Modules
 * already uploaded with their current video are skipped. Returns how many are in line.
 */
export async function queueCourseOnYouTube(family: string, projectId: string) {
  const settings = await getYouTubeSettings(family, "adult");
  if (!settings || settings.channelId !== ADULT_CHANNEL_ID) throw new Error("Спершу підключи канал дорослих курсів AI-TUTOR-EDU у Майстерні YouTube.");
  const refresh = openToken(settings.token);
  if (!refresh) throw new Error("Підключи канал AI-TUTOR-EDU ще раз у Майстерні YouTube.");
  if (!(await verifiedOrQuotaOut(await youtubeAccessToken(refresh)))) throw new Error(NOT_VERIFIED);
  const project = await readStudioProject(family, projectId);
  if (!project?.plan) throw new Error("Курс не знайдено.");
  const ids = project.plan.lessons.map((_, index) => studioDeckId(family, projectId, index));
  const queue: string[] = [];
  for (const id of ids) {
    const deck = await getDeck(family, id);
    if (!deck || !isAdultDeck(deck)) continue;
    if (deck.youtube?.state === "ready" && deck.youtube.videoAt && deck.youtube.videoAt === deck.video?.at) continue;
    queue.push(id);
  }
  const previous = settings.courses?.[projectId];
  const course: Course = { title: project.plan.title.slice(0, 150), playlistId: previous?.playlistId, queue };
  await updateYouTubeSettings(family, { courses: { ...(settings.courses ?? {}), [projectId]: course } }, "adult");
  await startHead(family, course);
  return queue.length;
}

/**
 * D-237: a weekly news issue that passed its final fact check joins the adult channel's line under
 * the news «course» (its own playlist «Новини ШІ щотижня»). Without a connected, verified channel it
 * waits in the line and goes up once the channel is there.
 */
export async function queueNewsOnYouTube(family: string, deckId: string) {
  const settings = await getYouTubeSettings(family, "adult");
  if (!settings || settings.channelId !== ADULT_CHANNEL_ID) throw new Error("Канал AI-TUTOR-EDU не підключено: випуск чекає, поки канал підключать у Майстерні YouTube.");
  const previous = settings.courses?.[NEWS_COURSE_KEY];
  const course: Course = { title: NEWS_PLAYLIST_TITLE, playlistId: previous?.playlistId, queue: [...(previous?.queue ?? []).filter(id => id !== deckId), deckId] };
  await updateYouTubeSettings(family, { courses: { ...(settings.courses ?? {}), [NEWS_COURSE_KEY]: course } }, "adult");
  await startHead(family, course);
}

export async function courseYouTubeState(family: string, projectId: string) {
  const settings = await getYouTubeSettings(family, "adult").catch(() => null);
  if (!settings) return { connected: false as const };
  const course = settings.courses?.[projectId];
  return { connected: true as const, channel: settings.channelTitle, handle: settings.channelHandle, waiting: course?.queue.length ?? 0, playlistId: course?.playlistId ?? null };
}

async function save(family: string, id: string, youtube: DeckYouTube) {
  const fresh = await getDeck(family, id);
  if (fresh) await updateDeck(family, id, fresh, { youtube });
}

/** D-232: «МОДУЛЬ N · CHATGPT» chip, the short topic, the module's first picture on the right. */
async function courseCover(access: string, videoId: string, deck: NarratedDeck, course: string) {
  const en = isEnglishDeck(deck);
  const news = isNewsDeck(deck);
  const n = deck.title.match(/^\s*(?:Модуль|Module)\s+(\d+)\./iu)?.[1];
  const short = course.split(/[:—|]/u)[0]!.trim().split(" ")[0] ?? "";
  const chip = news ? "Новини ШІ · тиждень" : `${n ? `${en ? "Module" : "Модуль"} ${n}` : en ? "Course module" : "Модуль курсу"}${short && short.length <= 14 ? ` · ${short}` : ""}`;
  // A real picture of the topic; a screenshot is unreadable at cover size, so then Вогник stands in.
  const visual = (deck.generated?.plan?.slides ?? []).map(sl => sl.visual).find(v => v?.path && !["none", "diagram", "map", "screen"].includes(v.kind ?? ""));
  const picture = visual?.path ? await loadDeckImage(visual.path).catch(() => undefined) : undefined;
  // D-237: the cover of a news issue says the week, not the long «Новини ШІ за тиждень: …».
  const title = news ? deck.title.replace(/^Новини ШІ за тиждень:\s*/u, "Головне за ") : deck.title;
  const jpeg = await lessonThumbnail({ title, subject: null, picture, chip, adult: true });
  await setThumbnail(access, videoId, jpeg);
}

/** One step of a module's upload (video, then subtitles, then playlist), like the children's lessons. */
export async function publishCourseModule(family: string, id: string, deck: NarratedDeck, y: DeckYouTube): Promise<{ requeue: true } | undefined> {
  const settings = await getYouTubeSettings(family, "adult");
  // D-232a: modules go only to @AI-TUTOR-EDU, never to a channel picked by mistake.
  if (!settings || settings.channelId !== ADULT_CHANNEL_ID) throw new YouTubeError("Adult channel is not connected", "not_configured");
  const refresh = openToken(settings.token);
  if (!refresh) throw new YouTubeError("YouTube token cannot be read", "revoked");
  const access = await youtubeAccessToken(refresh);
  if (deck.video?.state !== "ready" || !deck.video.at) throw new Error("Відео модуля ще не готове.");
  // D-232b: never upload a module the channel cannot take (YouTube rejects it only after the upload).
  if (y.videoAt !== deck.video.at && !(await longUploadsAllowed(access))) throw new Error(NOT_VERIFIED);
  // D-232: the channel's About, keywords and watermark (once per version; never stops the upload).
  await setUpAdultChannel(family).catch(e => console.error(`adult channel setup failed: ${(e as Error).message}`));
  const found = courseOf(settings, id);
  const courseTitle = found?.[1].title ?? "Курс";
  const plan = deck.generated?.plan?.slides ?? [];
  // D-235: an English version goes up in English: texts, tags, subtitles, cover and playlist.
  const en = isEnglishDeck(deck);
  // D-237: a news issue carries its checked items' primary sources in the description.
  const issue = isNewsDeck(deck) ? await readNewsIssue(family, deck.generated!.course!.news!.issueId) : null;
  if (isNewsDeck(deck) && (!issue || issue.final?.verdict !== "pass")) throw new Error("Випуск новин не пройшов фінальну перевірку фактів — не викладається.");

  if (y.videoAt !== deck.video.at) {
    // D-265: critical remarks of the reviewer keep a module off the channel too.
    const verdict = isNewsDeck(deck) ? "publish" : gateVerdict(deck.gate, deck.slides);
    if (!verdict) {
      // Made before the gate, or changed since its check: checked now, uploaded only after that.
      const { done } = await auditStep(family, id, { ...deck, youtube: y }, { subject: courseTitle, grade: null });
      if (done) {
        const checked = await getDeck(family, id);
        if (checked && !gateVerdict(checked.gate, checked.slides)) throw new Error("Перевірка модуля не дала результату.");
      }
      return { requeue: true };
    }
    if (verdict === "hold") {
      await save(family, id, { ...y, state: "held", failures: 0, error: "Рецензент має критичні зауваження до цього модуля: спершу їх треба виправити." });
      return;
    }
    const file = await createServiceClient().storage.from(VIDEO_BUCKET).download(videoPath(family, id));
    if (file.error || !file.data) throw new Error("Не вдалося прочитати відео модуля.");
    const seconds = await slideSeconds(family, id, deck).catch(() => null);
    const chapters = seconds ? await lessonChapters(family, id, deck, seconds) : "";
    const uploaded = await uploadVideo(access, new Uint8Array(await file.data.arrayBuffer()), issue ? {
      title: deck.title.slice(0, 100),
      description: withChapters(newsDescription(issue.week, issue.verified), chapters),
      tags: newsTags(issue.verified),
      allowedLinks: newsLinks(issue.verified),
      privacy: settings.privacy,
      forKids: false,
      language: "uk",
    } : {
      title: moduleVideoTitle(deck.title, courseTitle),
      description: withModuleChapters(moduleDescription({ title: deck.title, course: courseTitle, slides: plan, en }), chapters),
      tags: moduleTags(deck.title, courseTitle, en),
      privacy: settings.privacy,
      forKids: false,
      language: en ? "en" : "uk",
      aiCourse: true,
    });
    // D-232: the module's own cover (best effort; YouTube allows covers only on a verified channel).
    await courseCover(access, uploaded.videoId, deck, courseTitle).catch(e => console.error(`course cover failed: ${(e as Error).message}`));
    await save(family, id, { ...y, state: "pending", videoId: uploaded.videoId, videoAt: deck.video.at, privacy: uploaded.privacy, playlistId: undefined, playlistItemId: undefined, captions: undefined, error: undefined, failures: 0 });
    return { requeue: true };
  }

  if (y.videoId && !y.captions) {
    // Our own subtitles: best effort, a failure never keeps the module off the channel.
    let captions: DeckYouTube["captions"] = "ready";
    try {
      const seconds = await slideSeconds(family, id, deck);
      // Adult modules have no brand intro (D-203), so the slides start at 0.
      const srt = captionsSrt(deck.slides.map((s, i) => ({ narration: s.narration, seconds: seconds[i]! })), SLIDE_PAUSE_SECONDS);
      await uploadCaptions(access, y.videoId, srt, en ? "en" : "uk", en ? "English" : "Українська");
    } catch (error) {
      console.error(`course captions failed: ${(error as Error).message}`);
      captions = "failed";
    }
    await save(family, id, { ...y, captions });
    return { requeue: true };
  }

  let playlistId = y.playlistId, playlistItemId = y.playlistItemId;
  if (y.videoId && found && !playlistItemId) {
    const [projectId, course] = found;
    playlistId = course.playlistId;
    if (!playlistId) {
      playlistId = await createPlaylist(access, course.title, settings.privacy, fetch, en ? "en" : "uk");
      const project = projectId === NEWS_COURSE_KEY ? null : await readStudioProject(family, projectId).catch(() => null);
      // D-232: never the plan's overview (it holds the team's notes on method): the title and module titles only.
      const about = projectId === NEWS_COURSE_KEY ? NEWS_PLAYLIST_ABOUT : coursePlaylistAbout(course.title, project?.plan?.lessons.map(l => l.title) ?? [], en);
      await describePlaylist(access, playlistId, course.title, about, fetch, en ? "en" : "uk", true).catch(e => console.error(`course playlist description failed: ${(e as Error).message}`));
      const fresh = await getYouTubeSettings(family, "adult");
      const current = fresh?.courses?.[projectId] ?? course;
      await updateYouTubeSettings(family, { courses: { ...(fresh?.courses ?? {}), [projectId]: { ...current, playlistId } } }, "adult");
    }
    playlistItemId = await addToPlaylist(access, playlistId, y.videoId);
  }
  await save(family, id, { ...y, state: "ready", playlistId, playlistItemId, error: undefined, failures: 0, at: new Date().toISOString() });
  // D-239 (Alex 2026-12-19 «до курсу наріж шортсів»): with the module on @AI-TUTOR-EDU the team decides
  // whether a moment deserves a Short; if so it is made and uploaded there by itself (not for news issues).
  let short = false;
  if (settings.autoShorts !== false) {
    const fresh = await getDeck(family, id);
    if (fresh && !fresh.short && shortPossible(fresh)) {
      await updateDeck(family, id, fresh, { short: { ...shortRequest(fresh, false).short, auto: true } });
      short = true;
    }
  }
  // D-232: module 1 of the first course on the channel is the trailer for visitors who have not subscribed.
  if (y.videoId && found && studioDeckId(family, found[0], 0) === id) await setAdultTrailerOnce(family, access, y.videoId);

  // Next module of the course: out of the line, and the new head starts if its video is ready.
  const latest = await getYouTubeSettings(family, "adult");
  const entry = courseOf(latest, id);
  if (latest && entry) {
    const [projectId, course] = entry;
    const next = { ...course, queue: course.queue.filter(q => q !== id) };
    await updateYouTubeSettings(family, { courses: { ...(latest.courses ?? {}), [projectId]: next } }, "adult");
    await startHead(family, next).catch(e => console.error(`course next module failed: ${(e as Error).message}`));
  }
  return short ? { requeue: true } : undefined;
}
