import "server-only";
import { duplicateUploads, isThinAutoDescription, matchLesson, matchPlaylist, playlistGrade, playlistKey, playlistTitle, sectionTitle, videoDescription, videoTags, YOUTUBE_PRIVACY } from "@/lib/youtube-metadata";
import { forFamily } from "@/server/db/family-scope";
import { DECK_TYPE, getDeck, updateDeck } from "@/server/decks/store";
import type { NarratedDeck } from "@/lib/narrated-deck";
import {
  createPlaylist, markMadeForKids, myPlaylists, myUploads, playlistVideoIds, renamePlaylist, setVideoPrivacy, updateVideoSnippet,
  upsertPlaylistSection, YOUTUBE_EDUCATION_CATEGORY,
} from "./client";
import { updateYouTubeSettings, type YouTubeSettings } from "./settings";
import { writeVideoDescription } from "./describe";
import { videoTitle } from "@/lib/youtube-metadata";

/**
 * ADR-054: keeping the channel tidy. Playlists are "Предмет · N клас" (N from the active academic year); the
 * channel home has one section per grade that lists them. A playlist the
 * parent made by hand for the same subject is reused and renamed, never
 * duplicated.
 */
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

/** Finds (and renames to the house format) or creates the subject's playlist of the current grade. */
export async function subjectPlaylist(access: string, family: string, settings: YouTubeSettings, grade: number | null, subjectId: string, subject: string) {
  const playlists = await myPlaylists(access);
  const wanted = playlistTitle(subject, grade);
  let found = matchPlaylist(subject, grade, playlists);
  if (found && found.title !== wanted) {
    await renamePlaylist(access, found.id, wanted);
    found = { ...found, title: wanted };
  }
  const id = found?.id ?? await createPlaylist(access, wanted, settings.privacy);
  await updateYouTubeSettings(family, { playlists: { ...settings.playlists, [playlistSlot(grade, subjectId)]: id } });
  const list = found ? playlists.map(p => p.id === id ? { ...p, title: wanted } : p) : [...playlists, { id, title: wanted }];
  await refreshGradeSection(access, grade, list);
  return id;
}

export interface TidyReport { playlistsRenamed: number; descriptionsAdded: number; titlesFixed?: number; duplicatesHidden?: number; markedForKids: number; section: boolean; videos: number; failed: number; problem?: string }

/** "Навести порядок на каналі": house-format playlist names, a description for every
 * video that has none, readable titles, the "made for kids" mark and the grade section.
 * Nothing is deleted. The only privacy change: an older duplicate of a lesson (same title)
 * becomes private, the way an old version of a re-made lesson already does. */
export async function tidyChannel(access: string, family: string, settings: YouTubeSettings, grade: number | null): Promise<TidyReport> {
  const report: TidyReport = { playlistsRenamed: 0, descriptionsAdded: 0, titlesFixed: 0, duplicatesHidden: 0, markedForKids: 0, section: false, videos: 0, failed: 0 };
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
  const { data: subjects } = await scope.select("subjects", "id,name_uk").returns<{ id: string; name_uk: string }[]>();
  const { data: decks } = await scope.select("jobs", "payload").eq("type", DECK_TYPE).eq("payload->>state", "ready").returns<{ payload: NarratedDeck }[]>();

  // 1. Playlists: rename ungraded/uppercase ones to the house format, remember which subject each holds.
  const playlists = await myPlaylists(access);
  const slots = { ...settings.playlists };
  const subjectOfPlaylist = new Map<string, string>();
  for (const playlist of playlists) {
    const ownGrade = playlistGrade(playlist.title) ?? grade;
    const subject = (subjects ?? []).find(s => matchPlaylist(s.name_uk, ownGrade, [playlist]));
    const name = subject?.name_uk ?? playlist.title.replace(/\d{1,2}\s*-?\s*(й\s*)?клас\p{L}*|(^|\s)нуш(?=$|\s)/giu, " ").trim();
    subjectOfPlaylist.set(playlist.id, name);
    if (!playlistKey(name)) continue;
    const wanted = playlistTitle(name, ownGrade);
    if (playlist.title !== wanted && await attempt("назва плейлиста", playlist.title, () => renamePlaylist(access, playlist.id, wanted))) {
      playlist.title = wanted;
      report.playlistsRenamed++;
    }
    if (subject && !slots[playlistSlot(ownGrade, subject.id)]) slots[playlistSlot(ownGrade, subject.id)] = playlist.id;
  }
  await updateYouTubeSettings(family, { playlists: slots });

  // 2. Videos: description, tags, category and the "made for kids" mark where missing.
  const videoSubject = new Map<string, string>();
  for (const playlist of playlists) for (const id of await playlistVideoIds(access, playlist.id)) videoSubject.set(id, subjectOfPlaylist.get(playlist.id) ?? "");
  const lessons = (decks ?? []).map(d => d.payload).filter(d => d.slides.length);
  const videos = await myUploads(access);
  report.videos = videos.length;
  // D-151: every video without a real description gets one written from its lesson (in parallel,
  // so a nightly run stays short); a failed writer falls back to the plain template.
  const thin = videos.filter(v => !v.snippet.description?.trim() || isThinAutoDescription(v.snippet.description)).slice(0, 15);
  await Promise.all(thin.map(async video => {
    const subject = videoSubject.get(video.id) || null;
    const deck = matchLesson(video.snippet.title, lessons);
    const plan = deck?.generated?.plan?.slides ?? [];
    const written = await writeVideoDescription(family, { title: video.snippet.title, subject, grade, deck }).catch(error => {
      console.error(`youtube description writer failed for "${video.snippet.title}": ${(error as Error).message}`);
      return null;
    });
    const description = written?.description
      ?? videoDescription({ title: video.snippet.title, subject, grade, headings: plan.map(s => s.heading), takeaways: plan.map(s => s.takeaway) });
    if (description === video.snippet.description && videoTitle(video.snippet.title) === video.snippet.title) return;
    const snippet = {
      ...video.snippet,
      title: videoTitle(video.snippet.title),
      description,
      tags: videoTags(video.snippet.title, subject, grade, [...(written?.tags ?? []), ...(video.snippet.tags ?? [])]),
      categoryId: YOUTUBE_EDUCATION_CATEGORY,
      defaultLanguage: video.snippet.defaultLanguage ?? "uk",
      defaultAudioLanguage: video.snippet.defaultAudioLanguage ?? "uk",
    };
    const ok = await attempt("опис", video.snippet.title, () => updateVideoSnippet(access, video, snippet));
    if (ok) {
      if (snippet.title !== video.snippet.title) report.titlesFixed!++;
      video.snippet = snippet;
      report.descriptionsAdded++;
    }
  }));
  // File-style titles ("Урок_17_Хмарна_Безпека") get spaces.
  for (const video of videos) {
    const title = videoTitle(video.snippet.title);
    if (title === video.snippet.title) continue;
    if (await attempt("назва відео", video.snippet.title, () => updateVideoSnippet(access, video, { ...video.snippet, title }))) {
      video.snippet.title = title;
      report.titlesFixed!++;
    }
  }
  // The same lesson uploaded twice: the newest copy stays public, older ones become private (never deleted).
  for (const { keep, retire } of duplicateUploads(videos)) {
    for (const old of retire) {
      if (!await attempt("повтор уроку", old.snippet.title, () => setVideoPrivacy(access, old.id, "private"))) continue;
      old.status.privacyStatus = "private";
      report.duplicatesHidden!++;
      await relinkDecks(family, old.id, keep.id);
    }
  }
  for (const video of videos) {
    if (video.status.selfDeclaredMadeForKids !== true && video.status.madeForKids !== true && YOUTUBE_PRIVACY.includes(video.status.privacyStatus)) {
      if (await attempt("позначка «для дітей»", video.snippet.title, () => markMadeForKids(access, video))) report.markedForKids++;
    }
  }

  // 3. The grade's section on the channel home page.
  report.section = await refreshGradeSection(access, grade, playlists);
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
