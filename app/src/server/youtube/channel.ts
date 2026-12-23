import "server-only";
import { AUTHOR_PLAYLIST } from "@/lib/youtube-digest";
import { START_HERE_PLAYLIST, startHereDescription, startHereVideos } from "@/lib/youtube-start-here";
import { withPlaylistLink } from "@/lib/deck-opening";
import { similarTitles, sameLessonContent, CHAPTERS_HEADING, FAMILY_STORY, FEEDBACK_EMAIL, withChannelFooter, hasChapters, withChapters, NOT_OFFICIAL, withoutParagraphNumbers, channelKeywords, duplicateUploads, titleKey, isThinAutoDescription, matchLesson, playlistDescription, searchPhrases, searchTitle, matchPlaylist, playlistGrade, playlistKey, playlistTitle, sectionTitle, videoDescription, videoTags, YOUTUBE_PRIVACY } from "@/lib/youtube-metadata";
import { forFamily } from "@/server/db/family-scope";
import { DECK_TYPE, getDeck, updateDeck } from "@/server/decks/store";
import type { NarratedDeck } from "@/lib/narrated-deck";
import {
  addToPlaylist, createPlaylist, describePlaylist, markMadeForKids, tuneChannelSearch, myPlaylists, myUploads, playlistItems, playlistVideoIds, removeFromPlaylist, renamePlaylist, setChannelTrailer, setVideoPrivacy, updateVideoSnippet,
  upsertPlaylistSection, upsertSinglePlaylistSection, YOUTUBE_EDUCATION_CATEGORY, type ChannelVideo,
  brokenUpload,
} from "./client";
import { getYouTubeSettings, updateYouTubeSettings, type YouTubeSettings } from "./settings";
import { writeVideoDescription } from "./describe";
import { applyCover, coversBlocked, COVER_VERSION, COVERS_ON_EXISTING, isLiterature, LITERATURE_COVER_VERSION } from "./covers";
import { lessonChapters } from "./chapters";
import { channelSeries, findSeriesVideos, tidySeries, unlinkBrokenEpisodes } from "./series";
import { distinctTitles } from "./titles";
import { publicTextProblem } from "@/lib/youtube-public-text";
import { ADULT_CHANNEL_URL } from "@/lib/adult-channel";

/**
 * ADR-054: keeping the channel tidy. Playlists are "Предмет · N клас" (N from the active academic year); the
 * channel home has one section per grade that lists them. A playlist the
 * parent made by hand for the same subject is reused and renamed, never
 * duplicated.
 */
/** Bump to rewrite every video's title and description once more (2026-12-04: titles name the real topic). */
export const SEO_VERSION = 1;
/** D-164: bump to add chapters once more to every lesson video the app uploaded. */
export const CHAPTERS_VERSION = 2; // 2: the title slide is always «Вступ», no «Урок N» in chapter names

/** Alex 2026-12-04: the channel's "About" tells his story; no "за програмою НУШ" claim. */
export const CHANNEL_ABOUT = [
  "Привіт! Я тато, який створює уроки для своєї доньки-шестикласниці. Робимо їх разом із ШІ-помічником Вогником: яскраві презентації з озвученням, картами, справжніми фото та простими поясненнями.",
  "Я не вчитель, тому кожен урок перед публікацією проходить перевірку фактів. Ділюся ними безкоштовно з дітьми України, які зараз живуть у різних куточках світу й не мають змоги ходити до української школи.",
  `Важливо: ${NOT_OFFICIAL.charAt(0).toLowerCase()}${NOT_OFFICIAL.slice(1)}`,
  "Тут уроки з історії, географії, математики, інформатики, української та зарубіжної літератури. Плейлисти згруповані за класами й предметами, нові уроки з'являються щотижня. Якщо урок допоміг вашій дитині, поставте лайк і підпишіться на канал, щоб не пропустити нові.",
  `Побажання, ідеї нових тем і зауваження пишіть на ${FEEDBACK_EMAIL}`,
  // D-232: the cross-link to the adult courses channel, for parents.
  `Для батьків: короткі курси про штучний інтелект і цифрову безпеку на каналі ${ADULT_CHANNEL_URL}`,
].join("\n\n");

export const playlistSlot = (grade: number | null, subjectId: string) => `${grade ?? 0}:${subjectId}`;

/** The home-page section of this grade lists every playlist of the grade (best effort). */
export async function refreshGradeSection(access: string, grade: number | null, playlists?: { id: string; title: string }[]) {
  if (!grade) return false;
  const all = playlists ?? await myPlaylists(access);
  const ids = all.filter(p => playlistGrade(p.title) === grade).map(p => p.id);
  if (!ids.length) return false;
  try {
    await upsertPlaylistSection(access, sectionTitle(grade), ids);
    return true;
  } catch (error) {
    console.error(`youtube section failed: ${(error as Error).message}`);
    return false;
  }
}

/** Section on the channel home for courses outside the school timetable (no grade). */
export const COURSES_SECTION = "Пізнавальні курси";

/** Playlists of the family's courses (subjects of kind "course") — kept without a grade and out
 * of the grade sections, in their own home-page section (best effort). */
export async function refreshCoursesSection(access: string, ids: string[]) {
  if (!ids.length) return false;
  try {
    await upsertPlaylistSection(access, COURSES_SECTION, ids);
    return true;
  } catch (error) {
    console.error(`youtube courses section failed: ${(error as Error).message}`);
    return false;
  }
}

/** Ids of the course playlists remembered in the settings (slot "0:<course subject id>"). */
export function coursePlaylistIds(slots: Record<string, string>, courseIds: ReadonlySet<string>) {
  return [...new Set(Object.entries(slots).filter(([slot]) => slot.startsWith("0:") && courseIds.has(slot.slice(2))).map(([, id]) => id))];
}

/** Finds (and renames to the house format) or creates the subject's playlist of the current grade.
 * `grade` null: a course outside the school timetable — a playlist without a grade. */
export async function subjectPlaylist(access: string, family: string, settings: YouTubeSettings, grade: number | null, subjectId: string, subject: string) {
  const playlists = await myPlaylists(access);
  const wanted = playlistTitle(subject, grade);
  let found = matchPlaylist(subject, grade, playlists);
  if (found && found.title !== wanted) {
    await renamePlaylist(access, found.id, wanted);
    found = { ...found, title: wanted };
  }
  const id = found?.id ?? await createPlaylist(access, wanted, settings.privacy);
  const slots = { ...settings.playlists, [playlistSlot(grade, subjectId)]: id };
  await updateYouTubeSettings(family, { playlists: slots });
  const list = found ? playlists.map(p => p.id === id ? { ...p, title: wanted } : p) : [...playlists, { id, title: wanted }];
  if (grade) await refreshGradeSection(access, grade, list);
  else await refreshCoursesSection(access, [...new Set(Object.entries(slots).filter(([slot]) => slot.startsWith("0:")).map(([, value]) => value))]);
  return id;
}

export interface TidyReport { chaptersAdded?: number; startHere?: boolean; trailer?: boolean; coversSet?: number; playlistsRenamed: number; descriptionsAdded: number; titlesFixed?: number; duplicatesHidden?: number; searchTuned?: number; markedForKids: number; section: boolean; videos: number; failed: number; problem?: string }

/** "Навести порядок на каналі": house-format playlist names, a description for every
 * video that has none, readable titles, the "made for kids" mark and the grade section.
 * Nothing is deleted. The only privacy change: an older duplicate of a lesson (same title)
 * becomes private, the way an old version of a re-made lesson already does. */
export async function tidyChannel(access: string, family: string, settings: YouTubeSettings, grade: number | null, deadline = Number.POSITIVE_INFINITY): Promise<TidyReport> {
  const report: TidyReport = { playlistsRenamed: 0, descriptionsAdded: 0, titlesFixed: 0, duplicatesHidden: 0, searchTuned: 0, markedForKids: 0, section: false, videos: 0, failed: 0 };
  // One video YouTube refuses (a scheduled premiere, a video under review) must not stop the rest.
  const attempt = async (what: string, title: string, step: () => Promise<void>) => {
    try {
      await step();
      return true;
    } catch (error) {
      console.error(`youtube tidy ${what} failed for "${title}": ${(error as Error).message}`);
      report.failed++;
      report.problem ??= `«${title}»: ${what} — ${(error as Error).message}`.slice(0, 200);
      return false;
    }
  };
  const scope = forFamily(family);
  const { data: subjects } = await scope.select("subjects", "id,name_uk,kind").returns<{ id: string; name_uk: string; kind?: string | null }[]>();
  // Courses outside the school timetable keep playlists and titles without a grade.
  const courseIds = new Set((subjects ?? []).filter(s => s.kind === "course").map(s => s.id));
  const courseNames = new Set((subjects ?? []).filter(s => s.kind === "course").map(s => s.name_uk));
  const gradeOf = (subject: string | null | undefined) => subject && courseNames.has(subject) ? null : grade;
  const { data: decks } = await scope.select("jobs", "id,payload").eq("type", DECK_TYPE).eq("payload->>state", "ready").returns<{ id: string; payload: NarratedDeck }[]>();

  // 1. Playlists: rename ungraded/uppercase ones to the house format, remember which subject each holds.
  const playlists = await myPlaylists(access);
  const slots = { ...settings.playlists };
  const subjectOfPlaylist = new Map<string, string>();
  const coursePlaylists = new Set(coursePlaylistIds(slots, courseIds));
  // D-162: «Від автора» is not a subject: never renamed, its videos keep their own text and audience.
  const authorVideos = new Set(settings.author?.videos ?? []);
  const isAuthorList = (p: { id: string; title: string }) => p.id === settings.author?.playlistId || p.title.trim().toLowerCase() === AUTHOR_PLAYLIST.toLowerCase();
  // D-164: «Почни тут» holds lessons of many subjects; it is not a subject playlist either.
  const isStartList = (p: { id: string; title: string }) => p.id === settings.startHere?.playlistId || p.title.trim() === START_HERE_PLAYLIST;
  // D-171: the parent's video and cartoon series keep their own playlists (not subjects).
  const series = await channelSeries(family).catch(e => { console.error(`series not read: ${(e as Error).message}`); return []; });
  const seriesLists = new Set(Object.values(settings.series ?? {}));
  const seriesNames = new Set(series.map(x => x.title.toLowerCase()));
  const isSeriesList = (p: { id: string; title: string }) => seriesLists.has(p.id) || seriesNames.has(p.title.trim().toLowerCase());
  for (const playlist of playlists) {
    if (isAuthorList(playlist) || isStartList(playlist) || isSeriesList(playlist)) continue;
    const isCourse = coursePlaylists.has(playlist.id);
    const ownGrade = isCourse ? null : playlistGrade(playlist.title) ?? grade;
    const subject = (subjects ?? []).filter(s => isCourse ? courseIds.has(s.id) : !courseIds.has(s.id)).find(s => matchPlaylist(s.name_uk, ownGrade, [playlist]));
    const name = subject?.name_uk ?? playlist.title.replace(/\d{1,2}\s*-?\s*(й\s*)?клас\p{L}*|(^|\s)нуш(?=$|\s)/giu, " ").trim();
    subjectOfPlaylist.set(playlist.id, name);
    if (!playlistKey(name)) continue;
    const wanted = playlistTitle(name, ownGrade);
    if (playlist.title !== wanted && await attempt("назва плейлиста", playlist.title, () => renamePlaylist(access, playlist.id, wanted))) {
      playlist.title = wanted;
      report.playlistsRenamed++;
    }
    if (subject && !slots[playlistSlot(ownGrade, subject.id)]) slots[playlistSlot(ownGrade, subject.id)] = playlist.id;
    // Search: a playlist says what it is in words people type ("історія N клас").
    const about = playlistDescription(name, ownGrade);
    if (playlist.description !== about && await attempt("опис плейлиста", playlist.title, () => describePlaylist(access, playlist.id, playlist.title, about))) {
      playlist.description = about;
      report.searchTuned!++;
    }
  }
  await updateYouTubeSettings(family, { playlists: slots });

  // 2. Videos: description, tags, category and the "made for kids" mark where missing.
  const videoSubject = new Map<string, string>();
  // D-176: the subject playlist of each lesson video, linked from its description.
  const videoPlaylist = new Map<string, { id: string; title: string }>();
  for (const playlist of playlists) {
    if (isAuthorList(playlist)) {
      for (const id of await playlistVideoIds(access, playlist.id)) authorVideos.add(id);
      continue;
    }
    if (isStartList(playlist) || isSeriesList(playlist)) continue;
    for (const id of await playlistVideoIds(access, playlist.id)) {
      videoSubject.set(id, subjectOfPlaylist.get(playlist.id) ?? "");
      videoPlaylist.set(id, playlist);
    }
  }
  const lessons = (decks ?? []).map(d => d.payload).filter(d => d.slides.length && !d.digest);
  const uploads = await myUploads(access);
  // D-211: a Short cut from a lesson is not a second copy of that lesson (never hidden or retitled).
  const shortVideos = new Set(settings.shorts ?? []);
  const videos = uploads.filter(v => !authorVideos.has(v.id) && !shortVideos.has(v.id));
  // Lesson videos never become cartoon episodes by a look-alike title.
  const lessonIds = new Set(videos.filter(v => lessons.some(d => d.youtube?.videoId === v.id) || matchLesson(v.snippet.title, lessons)).map(v => v.id));
  // A private video is never an episode (2026-12-09: the wrong upload of episode 1 is private, the right one is public).
  // A stuck upload (never finishes processing) is not an episode: unlink it so the episode goes up again (2026-12-16).
  const broken = new Set(videos.filter(v => brokenUpload(v)).map(v => v.id));
  if (broken.size) await unlinkBrokenEpisodes(family, series, broken).catch(e => console.error(`unlink broken episodes failed: ${(e as Error).message}`));
  const seriesFound = findSeriesVideos(series, videos.filter(v => v.status.privacyStatus !== "private" && !broken.has(v.id)), lessonIds);
  const seriesVideos = new Set(seriesFound.keys());
  report.videos = videos.length;

  // The same lesson uploaded twice: the newest copy stays public, older ones become private
  // (never deleted). By title, and by lesson: two versions of one topic in the app.
  const retire = async (old: string, keep: string) => {
    const video = videos.find(v => v.id === old);
    if (!video || video.status.privacyStatus === "private") return;
    if (!await attempt("повтор уроку", video.snippet.title, () => setVideoPrivacy(access, old, "private"))) return;
    video.status.privacyStatus = "private";
    report.duplicatesHidden!++;
    await relinkDecks(family, old, keep);
  };
  for (const { keep, retire: olds } of duplicateUploads(videos)) for (const old of olds) await retire(old.id, keep.id);
  const versions = new Map<string, NarratedDeck[]>();
  for (const d of lessons) if (d.youtube?.videoId) versions.set(titleKey(d.title), [...versions.get(titleKey(d.title)) ?? [], d]);
  for (const group of versions.values()) {
    const ids = [...new Set(group.sort((a, b) => (b.video?.at ?? "").localeCompare(a.video?.at ?? "")).map(d => d.youtube!.videoId!))];
    for (const old of ids.slice(1)) await retire(old, ids[0]!);
  }

  // D-151 + Alex 2026-12-04: a video gets a title naming its real topic (no "Урок 19", no
  // "діагностична №4") and a description written from its lesson: every video without a real
  // description, and once every video already on the channel (SEO_VERSION). In batches, so a
  // nightly run stays short; the rest continue the next night. A failed writer falls back to the template.
  const seoDone = new Set(settings.seo?.version === SEO_VERSION ? settings.seo.done : []);
  const chaptersDone = new Set(settings.chapters?.version === CHAPTERS_VERSION ? settings.chapters.done : []);
  // Lesson passes (descriptions, titles, look-alikes, covers, chapters) leave series episodes alone.
  const live = videos.filter(v => v.status.privacyStatus !== "private" && !seriesVideos.has(v.id));
  // D-192: literature titles that open with the author are written again once ("work first, then author").
  const workFirstDone = new Set(settings.workFirst ?? []);
  // D-208: a video whose title changed gets its cover drawn again (the cover shows the title's topic).
  const retitled = new Set<string>();
  const workFirstDue = (v: ChannelVideo) => /літератур/iu.test(videoSubject.get(v.id) ?? "") && !workFirstDone.has(v.id);
  const toWrite = live.filter(v => !v.snippet.description?.trim() || isThinAutoDescription(v.snippet.description) || !seoDone.has(v.id) || workFirstDue(v)
    // Alex 2026-12-09: any public text that fails the safety check is rewritten.
    || !!publicTextProblem(v.snippet.description ?? "") || !!publicTextProblem(v.snippet.title, "title")).slice(0, 30);
  for (let i = 0; i < toWrite.length && Date.now() < deadline; i += 10) await Promise.all(toWrite.slice(i, i + 10).map(async video => {
    const subject = videoSubject.get(video.id) || null;
    const deck = lessons.find(d => d.youtube?.videoId === video.id) ?? matchLesson(video.snippet.title, lessons);
    const plan = deck?.generated?.plan?.slides ?? [];
    const base = deck?.title ?? video.snippet.title;
    const written = await writeVideoDescription(family, { title: base, subject, grade: gradeOf(subject), deck }).catch(error => {
      console.error(`youtube description writer failed for "${video.snippet.title}": ${(error as Error).message}`);
      return null;
    });
    const description = (written?.description && !publicTextProblem(written.description) ? written.description : null)
      ?? videoDescription({ title: base, subject, grade: gradeOf(subject), headings: plan.map(s => s.heading), takeaways: plan.map(s => s.takeaway) });
    const title = searchTitle(written?.title && !publicTextProblem(written.title, "title") ? written.title : video.snippet.title, subject, gradeOf(subject));
    if (written) { seoDone.add(video.id); workFirstDone.add(video.id); }
    if (description === video.snippet.description && title === video.snippet.title) return;
    const snippet = {
      ...video.snippet,
      title,
      description,
      tags: videoTags(title, subject, gradeOf(subject), [...(written?.tags ?? []), ...(video.snippet.tags ?? [])]),
      categoryId: YOUTUBE_EDUCATION_CATEGORY,
      defaultLanguage: video.snippet.defaultLanguage ?? "uk",
      defaultAudioLanguage: video.snippet.defaultAudioLanguage ?? "uk",
    };
    const ok = await attempt("опис", video.snippet.title, () => updateVideoSnippet(access, video, snippet));
    if (ok) {
      if (snippet.title !== video.snippet.title) { report.titlesFixed!++; retitled.add(video.id); }
      video.snippet = snippet;
      report.descriptionsAdded++;
      chaptersDone.delete(video.id); // the new text has no chapters yet: added below
    } else { seoDone.delete(video.id); workFirstDone.delete(video.id); }
  }));
  await updateYouTubeSettings(family, { seo: { version: SEO_VERSION, done: [...seoDone].slice(-500) }, workFirst: [...workFirstDone].slice(-500) });

  // The same lesson twice under the same new title (the writer named both copies alike): the newest stays.
  for (const { keep, retire: olds } of duplicateUploads(videos)) for (const old of olds) await retire(old.id, keep.id);

  // Alex 2026-12-08: two videos with almost the same title. The same lesson (most slide headings
  // alike) keeps only its newest copy public; two different lessons get titles that tell them apart.
  const pairsDone = new Set(settings.titlePairs ?? []);
  const deckOf = (v: ChannelVideo) => lessons.find(d => d.youtube?.videoId === v.id) ?? matchLesson(v.snippet.title, lessons);
  const similar = live.filter(v => v.status.privacyStatus !== "private" && !seriesVideos.has(v.id));
  let looked = 0;
  for (let i = 0; i < similar.length && looked < 6; i++) for (let j = i + 1; j < similar.length && looked < 6; j++) {
    const [a, b] = [similar[i]!, similar[j]!];
    const key = [a.id, b.id].sort().join(":");
    if (pairsDone.has(key) || a.status.privacyStatus === "private" || b.status.privacyStatus === "private") continue;
    if ((videoSubject.get(a.id) ?? "") !== (videoSubject.get(b.id) ?? "") || !similarTitles(a.snippet.title, b.snippet.title)) continue;
    if (Date.now() > deadline + 60_000) break;
    looked++;
    const [da, db] = [deckOf(a), deckOf(b)];
    const headings = (d?: NarratedDeck) => d?.generated?.plan?.slides.map(s => s.heading) ?? [];
    if (da && db && da !== db && sameLessonContent(headings(da), headings(db))) {
      const [older, newer] = (a.snippet.publishedAt ?? "") < (b.snippet.publishedAt ?? "") ? [a, b] : [b, a];
      await retire(older.id, newer.id);
      pairsDone.add(key);
      continue;
    }
    const subject = videoSubject.get(a.id) || null;
    const renamed = await distinctTitles(family, { title: a.snippet.title, deck: da !== db ? da : undefined }, { title: b.snippet.title, deck: da !== db ? db : undefined })
      .catch(e => { console.error(`distinct titles failed: ${(e as Error).message}`); return null; });
    if (!renamed?.first || !renamed.second) continue;
    for (const [video, title] of [[a, renamed.first], [b, renamed.second]] as const) {
      const wanted = searchTitle(title, subject, gradeOf(subject));
      if (wanted === video.snippet.title) continue;
      const snippet = { ...video.snippet, title: wanted };
      if (await attempt("назва (схожі уроки)", video.snippet.title, () => updateVideoSnippet(access, video, snippet))) { video.snippet = snippet; report.titlesFixed!++; retitled.add(video.id); }
    }
    pairsDone.add(key);
  }
  await updateYouTubeSettings(family, { titlePairs: [...pairsDone].slice(-500) });

  // Titles: no "Урок N", no "§ 17", no "_", and the search words "Предмет N клас" at the end; tags with
  // the phrases people search for (Alex 2026-12-04: reach more children). Descriptions lose
  // textbook paragraph numbers too (Alex 2026-12-05). No AI here: cheap, every video, every run.
  for (const video of live) {
    if (video.status.privacyStatus === "private") continue;
    const subject = videoSubject.get(video.id) || null;
    const own = gradeOf(subject);
    const title = searchTitle(video.snippet.title, subject, own);
    const list = videoPlaylist.get(video.id);
    const footed = withChannelFooter(withoutParagraphNumbers(video.snippet.description ?? ""));
    // D-176: viewers who come from a playlist watch four times longer (channel statistics 2026-12-08).
    const description = list && playlistKey(subject ?? "") ? withPlaylistLink(footed, list.id, list.title) : footed;
    const phrase = searchPhrases(subject, own)[0]!;
    const tagged = (video.snippet.tags ?? []).includes(phrase);
    if (title === video.snippet.title && tagged && description === (video.snippet.description ?? "")) continue;
    const tags = tagged ? video.snippet.tags : videoTags(title, subject, own, video.snippet.tags ?? []);
    if (await attempt("назва й ключові слова", video.snippet.title, () => updateVideoSnippet(access, video, { ...video.snippet, title, description, tags, categoryId: YOUTUBE_EDUCATION_CATEGORY }))) {
      if (title !== video.snippet.title) report.titlesFixed!++;
      if (!tagged) report.searchTuned!++;
      video.snippet = { ...video.snippet, title, description, tags };
    }
  }
  // Alex 2026-12-15: «ніяких номерів уроків чи параграфів в назвах» also covers the older copies the
  // keeper made private: he sees them in YouTube Studio («Урок 1 …»). Title only (and a description that
  // would fail the public check gets the plain template), no AI, a batch per run.
  const hidden = videos.filter(v => v.status.privacyStatus === "private" && !seriesVideos.has(v.id) && !!publicTextProblem(v.snippet.title, "title")).slice(0, 30);
  for (const video of hidden) {
    if (Date.now() >= deadline) break;
    const subject = videoSubject.get(video.id) || null;
    const title = searchTitle(video.snippet.title, subject, gradeOf(subject));
    if (title === video.snippet.title || publicTextProblem(title, "title")) continue;
    const cleaned = withoutParagraphNumbers(video.snippet.description ?? "");
    const description = publicTextProblem(cleaned) ? videoDescription({ title, subject, grade: gradeOf(subject), headings: [], takeaways: [] }) : cleaned;
    const tags = (video.snippet.tags ?? []).filter(t => !publicTextProblem(t, "tag"));
    if (await attempt("назва прихованої копії", video.snippet.title, () => updateVideoSnippet(access, video, { ...video.snippet, title, description, tags }))) {
      report.titlesFixed!++;
      video.snippet = { ...video.snippet, title, description, tags };
    }
  }

  const adults = new Set(series.filter(x => x.audience === "adults").map(x => x.id));
  for (const video of videos) {
    if (adults.has(seriesFound.get(video.id)?.seriesId ?? "")) continue;
    if (video.status.selfDeclaredMadeForKids !== true && video.status.madeForKids !== true && YOUTUBE_PRIVACY.includes(video.status.privacyStatus)) {
      if (await attempt("позначка «для дітей»", video.snippet.title, () => markMadeForKids(access, video))) report.markedForKids++;
    }
  }

  // D-171: series episodes: their playlist in order, «Назва | Серія, серія N», description, cover.
  if (seriesFound.size) {
    const set = await tidySeries(access, family, settings, series, seriesFound, videos, playlists, attempt, deadline)
      .catch(e => { console.error(`series tidy failed: ${(e as Error).message}`); return 0; });
    if (set) report.coversSet = (report.coversSet ?? 0) + set;
  }

  // D-163: the brand cover on videos already on the channel (when Alex chose it), a few per run.
  const coversDone = new Set(settings.covers?.version === COVER_VERSION ? settings.covers.done : []);
  const blocked = coversBlocked(await getYouTubeSettings(family).catch(() => settings));
  if (blocked) report.problem ??= blocked;
  else if (COVERS_ON_EXISTING) {
    const litDone = new Set(settings.literatureCovers?.version === LITERATURE_COVER_VERSION ? settings.literatureCovers.done : []);
    const litDue = (v: ChannelVideo) => isLiterature(videoSubject.get(v.id)) && !litDone.has(v.id);
    // Literature first (D-208), then any video still without this version's cover or with a new title.
    const due = live.filter(v => v.status.privacyStatus !== "private" && (!coversDone.has(v.id) || retitled.has(v.id) || litDue(v)))
      .sort((a, b) => Number(litDue(b)) - Number(litDue(a)));
    for (const video of due.slice(0, 16)) {
      if (Date.now() > deadline + 60_000) break;
      const deck = lessons.find(d => d.youtube?.videoId === video.id) ?? matchLesson(video.snippet.title, lessons);
      if (await applyCover(family, access, video.id, { title: video.snippet.title, subject: videoSubject.get(video.id) || null, grade, deck })) {
        report.coversSet = (report.coversSet ?? 0) + 1;
        if (isLiterature(videoSubject.get(video.id))) litDone.add(video.id);
      }
    }
    await updateYouTubeSettings(family, { literatureCovers: { version: LITERATURE_COVER_VERSION, done: [...litDone].slice(-500) } });
  }

  // D-164: chapters in the descriptions of lesson videos this app uploaded (times from the slides'
  // narration, no AI), a few per run. A video whose chapters cannot be made is not tried again.
  const deckIdOf = new Map((decks ?? []).map(d => [d.payload, d.id]));
  for (const video of live.filter(v => v.status.privacyStatus !== "private" && !chaptersDone.has(v.id) && (!hasChapters(v.snippet.description) || v.snippet.description!.includes(CHAPTERS_HEADING))).slice(0, 8)) {
    if (Date.now() > deadline + 60_000) break;
    const deck = lessons.find(d => d.youtube?.videoId === video.id && d.youtube.videoAt === d.video?.at);
    const id = deck && deckIdOf.get(deck);
    if (!deck || !id) { chaptersDone.add(video.id); continue; }
    const chapters = await lessonChapters(family, id, deck);
    if (!chapters) { chaptersDone.add(video.id); continue; }
    const description = withChapters(video.snippet.description ?? "", chapters);
    if (await attempt("розділи уроку", video.snippet.title, () => updateVideoSnippet(access, video, { ...video.snippet, description }))) {
      video.snippet = { ...video.snippet, description };
      chaptersDone.add(video.id);
      report.chaptersAdded = (report.chaptersAdded ?? 0) + 1;
    }
  }
  await updateYouTubeSettings(family, { chapters: { version: CHAPTERS_VERSION, done: [...chaptersDone].slice(-500) } });

  // 3. The grade's section on the channel home page.
  report.section = await refreshGradeSection(access, grade, playlists);
  await refreshCoursesSection(access, [...coursePlaylists]);
  // 4. Channel keywords for search (the parent's own description and keywords stay).
  // School subjects only (a course's long name is not a channel keyword).
  const names = [...new Set((subjects ?? []).filter(s => !courseIds.has(s.id)).map(s => s.name_uk).filter(n => [...subjectOfPlaylist.values()].includes(n)))];
  if (await attempt("ключові слова каналу", "канал", async () => { if (await tuneChannelSearch(access, channelKeywords(names, grade), CHANNEL_ABOUT)) report.searchTuned!++; })) { /* counted above */ }

  // 5. D-164: the channel home for new visitors: the latest «Від автора» as the trailer and «Почни тут».
  const publicIds = new Set(uploads.filter(v => v.status.privacyStatus === "public").map(v => v.id));
  const trailer = [...(settings.author?.videos ?? [])].reverse().find(id => publicIds.has(id));
  if (trailer) await attempt("трейлер каналу", "канал", async () => { report.trailer = await setChannelTrailer(access, trailer); });
  await attempt("«Почни тут»", "канал", async () => { report.startHere = await refreshStartHere(access, family, settings, playlists, lessons, publicIds); });
  return report;
}

/** A lesson whose copy was retired as a duplicate now points at the copy that stays. */
export async function relinkDecks(family: string, from: string, to: string) {
  const { data } = await forFamily(family).select("jobs", "id,payload").eq("type", DECK_TYPE).eq("payload->youtube->>videoId", from).returns<{ id: string; payload: NarratedDeck }[]>();
  for (const row of data ?? []) {
    const deck = await getDeck(family, row.id);
    if (deck?.youtube?.videoId === from) await updateDeck(family, row.id, deck, { youtube: { ...deck.youtube, videoId: to, playlistItemId: undefined } });
  }
}

/** D-164: keeps the «Почни тут» playlist (best-reviewed lessons, one per subject first) and its home-page shelf. */
async function refreshStartHere(access: string, family: string, settings: YouTubeSettings, playlists: { id: string; title: string }[], lessons: NarratedDeck[], publicIds: Set<string>) {
  const wanted = startHereVideos(lessons.filter(d => d.youtube?.videoId && publicIds.has(d.youtube.videoId) && d.youtube.quality?.scores)
    .map(d => ({ videoId: d.youtube!.videoId!, subject: d.subjectId, scores: d.youtube!.quality!.scores, at: d.youtube!.at ?? d.video?.at ?? "" })));
  if (wanted.length < 3) return false;
  let playlistId = playlists.find(p => p.id === settings.startHere?.playlistId || p.title.trim() === START_HERE_PLAYLIST)?.id;
  if (!playlistId) {
    playlistId = await createPlaylist(access, START_HERE_PLAYLIST, "public");
    await describePlaylist(access, playlistId, START_HERE_PLAYLIST, startHereDescription(FAMILY_STORY));
  }
  const items = await playlistItems(access, playlistId);
  for (const item of items) if (!wanted.includes(item.videoId)) await removeFromPlaylist(access, item.itemId);
  for (const id of wanted) if (!items.some(i => i.videoId === id)) await addToPlaylist(access, playlistId, id);
  await updateYouTubeSettings(family, { startHere: { playlistId, videos: wanted } });
  await upsertSinglePlaylistSection(access, playlistId);
  return true;
}
