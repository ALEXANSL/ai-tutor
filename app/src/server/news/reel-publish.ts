import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { VIDEO_BUCKET } from "@/server/decks/video";
import { addToPlaylist, createPlaylist, describePlaylist, uploadVideo, youtubeAccessToken } from "@/server/youtube/client";
import { getYouTubeSettings, openToken, updateYouTubeSettings } from "@/server/youtube/settings";
import { ADULT_CHANNEL_ID, ADULT_CHANNEL_URL } from "@/lib/adult-channel";
import { FEEDBACK_EMAIL } from "@/lib/youtube-metadata";
import { NEWS_PLAYLIST_ABOUT, newsDescription, newsLinks, newsTags } from "@/lib/ai-news";
import { reelDescriptionEn, weekLabelEn, REEL_LANGS, REEL_PLAYLIST, type ReelLang } from "@/lib/news-reel";
import { readNewsIssue, saveNewsIssue, type NewsIssue } from "./store";

const PLAYLIST_ABOUT_EN = [
  "A weekly review of the most important artificial intelligence news in plain English: new models and versions, new features and plugins, research and important decisions.",
  "Every story is checked against its primary source: official company blogs, research papers, regulators' documents. Links are in each video's description.",
  `AI-TUTOR EDU: ${ADULT_CHANNEL_URL}`,
].join("\n\n");

function texts(issue: NewsIssue, lang: ReelLang) {
  const script = issue.reels![lang]!.script!;
  const items = script.order.map(n => issue.verified[n - 1]!);
  const shorts = " #shorts";
  if (lang === "en") {
    return {
      title: `${script.title.slice(0, 100 - shorts.length)}${shorts}`.slice(0, 100),
      description: reelDescriptionEn(weekLabelEn(issue.week.start, issue.week.end), script.headlines, items, ADULT_CHANNEL_URL, FEEDBACK_EMAIL),
      tags: ["AI news", "artificial intelligence", "AI this week", "tech news", ...items.map(i => i.company)].filter((t, i, a) => a.indexOf(t) === i).slice(0, 12),
      links: newsLinks(items),
    };
  }
  return {
    title: `${script.title.slice(0, 100 - shorts.length)}${shorts}`.slice(0, 100),
    description: newsDescription(issue.week, items),
    tags: newsTags(items),
    links: newsLinks(items),
  };
}

/** Uploads every finished language of the issue that is not on the channel yet (one per call). */
export async function uploadIssueReels(family: string, id: string): Promise<NewsIssue | null> {
  let issue = await readNewsIssue(family, id);
  if (!issue || issue.state !== "uploading") return issue;
  const lang = REEL_LANGS.find(l => issue!.reels?.[l]?.state === "ready" && !issue!.reels[l]!.videoId);
  if (!lang) {
    const any = REEL_LANGS.some(l => issue!.reels?.[l]?.videoId);
    return saveNewsIssue(family, id, issue, any
      ? { state: "published", videoId: issue.reels?.uk?.videoId ?? issue.reels?.en?.videoId, error: undefined }
      : { state: "held", error: "Жодне відео випуску не готове до викладання." });
  }
  const settings = await getYouTubeSettings(family, "adult");
  if (!settings || settings.channelId !== ADULT_CHANNEL_ID) throw new Error("Канал AI-TUTOR-EDU не підключено: випуск чекає, поки канал підключать у Майстерні YouTube.");
  const refresh = openToken(settings.token);
  if (!refresh) throw new Error("Не вдалося прочитати доступ до каналу YouTube.");
  const access = await youtubeAccessToken(refresh);
  const reel = issue.reels![lang]!;
  const file = await createServiceClient().storage.from(VIDEO_BUCKET).download(reel.video!.path);
  if (file.error || !file.data) throw new Error("Не вдалося прочитати відео випуску.");
  const t = texts(issue, lang);
  const uploaded = await uploadVideo(access, new Uint8Array(await file.data.arrayBuffer()), {
    title: t.title, description: t.description, tags: t.tags, allowedLinks: t.links,
    privacy: settings.privacy, forKids: false, language: lang, aiCourse: true,
  });
  // Saved at once: a failure below must never upload the same video again.
  issue = (await readNewsIssue(family, id))!;
  issue = await saveNewsIssue(family, id, issue, { reels: { ...issue.reels, [lang]: { ...reel, videoId: uploaded.videoId } }, error: undefined });
  // The language's own playlist (made once, described once); a failure here only skips the playlist.
  try {
    const { key, title } = REEL_PLAYLIST[lang];
    const fresh = await getYouTubeSettings(family, "adult");
    let playlistId = fresh?.courses?.[key]?.playlistId;
    if (!playlistId) {
      playlistId = await createPlaylist(access, title, settings.privacy, fetch, lang);
      await updateYouTubeSettings(family, { courses: { ...(fresh?.courses ?? {}), [key]: { title, playlistId, queue: fresh?.courses?.[key]?.queue ?? [] } } }, "adult");
      await describePlaylist(access, playlistId, title, lang === "en" ? PLAYLIST_ABOUT_EN : NEWS_PLAYLIST_ABOUT, fetch, lang, true).catch(e => console.error(`news playlist description failed: ${(e as Error).message}`));
    }
    await addToPlaylist(access, playlistId, uploaded.videoId);
  } catch (e) {
    console.error(`news playlist step failed (${lang}): ${(e as Error).message}`);
  }
  return issue;
}
