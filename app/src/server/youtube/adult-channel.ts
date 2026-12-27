import "server-only";
import { ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_ABOUT_EN, ADULT_CHANNEL_ID, ADULT_CHANNEL_KEYWORDS, ADULT_CHANNEL_SETUP_VERSION } from "@/lib/adult-channel";
import { clearChannelText, describePlaylist, myPlaylists, myUploads, setChannelLocalization, updateVideoSnippet, setChannelTrailer, setWatermark, tuneChannelSearch, unsetWatermark, youtubeAccessToken } from "./client";
import { withAuthorNote, withModuleFooter } from "@/lib/course-youtube";
import { EDU_WATERMARK_PNG_BASE64 } from "./edu-watermark";
import { forgetYouTube, getYouTubeSettings, openToken, updateYouTubeSettings, type YouTubeSettings } from "./settings";

/**
 * D-232 (Alex 2026-12-19): dresses the adult courses channel by itself once it is connected:
 * its About text (with the link to the children's channel), search keywords, Ukrainian as the
 * channel language, and the Вогник watermark over every video. Avatar, banner and the channel name
 * cannot be set through the API: the parent uploads them in YouTube Studio. Each step is best effort:
 * a refusal is saved and shown, and never stops a course upload.
 */
export async function setUpAdultChannel(family: string, force = false) {
  const settings = await getYouTubeSettings(family, "adult").catch(() => null);
  if (!settings) return null;
  // D-232a: never dress any channel but @AI-TUTOR-EDU.
  if (settings.channelId !== ADULT_CHANNEL_ID) return null;
  // A refused step is tried again at most once a day, not on every upload step.
  const fresh = settings.setup?.version === ADULT_CHANNEL_SETUP_VERSION && (!settings.setup.error || Date.now() - Date.parse(settings.setup.at) < 24 * 3600_000);
  if (!force && fresh) return settings.setup;
  const refresh = openToken(settings.token);
  if (!refresh) return null;
  const errors: string[] = [];
  try {
    const access = await youtubeAccessToken(refresh);
    await tuneChannelSearch(access, ADULT_CHANNEL_KEYWORDS, ADULT_CHANNEL_ABOUT).catch(e => { errors.push(`опис каналу: ${(e as Error).message}`); });
    // The Ukrainian About is the default; English viewers see its translation (Alex 2026-12-19).
    await setChannelLocalization(access, "en", ADULT_CHANNEL_ABOUT_EN).catch(e => { errors.push(`англійський опис: ${(e as Error).message}`); });
    const png = Uint8Array.from(Buffer.from(EDU_WATERMARK_PNG_BASE64, "base64"));
    await setWatermark(access, settings.channelId, png).catch(e => { errors.push(`водяний знак: ${(e as Error).message}`); });
    await refreshAuthorNotes(access).catch(e => { errors.push(`описи відео: ${(e as Error).message}`); });
  } catch (error) {
    errors.push(`доступ до каналу: ${(error as Error).message}`);
  }
  const setup = { ...(settings.setup ?? {}), version: ADULT_CHANNEL_SETUP_VERSION, at: new Date().toISOString(), error: errors.length ? errors.join("; ").slice(0, 500) : undefined };
  await updateYouTubeSettings(family, { setup }, "adult");
  if (errors.length) console.error(`adult channel setup: ${setup.error}`);
  return setup;
}

/**
 * Alex 2026-12-25: the videos and playlists already on the channel lose the old «a dad, not a certified
 * teacher» lines; the author is introduced by his experience instead. Only those lines change; a text
 * without them is not touched, except a module description whose footer was cut off (so a rerun costs only the reads). One refusal does not stop the others.
 */
export async function refreshAuthorNotes(access: string, fetchImpl: typeof fetch = fetch) {
  const failed: string[] = [];
  let changed = 0;
  for (const video of await myUploads(access, fetchImpl)) {
    const description = video.snippet.description ?? "";
    const next = withModuleFooter(withAuthorNote(description));
    if (next === description) continue;
    try { await updateVideoSnippet(access, video, { ...video.snippet, description: next }, fetchImpl, true); changed++; }
    catch (error) { failed.push(`${video.id}: ${(error as Error).message}`); }
  }
  for (const list of await myPlaylists(access, fetchImpl)) {
    const description = list.description ?? "";
    const next = withAuthorNote(description);
    if (next === description) continue;
    const language = /[\u0400-\u04FF]/u.test(next) ? "uk" : "en";
    try { await describePlaylist(access, list.id, list.title, next, fetchImpl, language, true); changed++; }
    catch (error) { failed.push(`${list.id}: ${(error as Error).message}`); }
  }
  console.log(`adult channel author notes: ${changed} updated, ${failed.length} failed`);
  if (failed.length) throw new Error(failed.slice(0, 3).join("; "));
  return changed;
}

/** D-232: the first uploaded module of the first course becomes the trailer for visitors who are not subscribed yet. */
export async function setAdultTrailerOnce(family: string, access: string, videoId: string) {
  const settings = await getYouTubeSettings(family, "adult").catch(() => null);
  if (!settings || settings.setup?.trailer) return;
  try {
    await setChannelTrailer(access, videoId);
    await updateYouTubeSettings(family, { setup: { version: settings.setup?.version ?? 0, at: settings.setup?.at ?? new Date().toISOString(), ...(settings.setup ?? {}), trailer: videoId } }, "adult");
  } catch (error) {
    console.error(`adult channel trailer failed: ${(error as Error).message}`);
  }
}

/**
 * D-232a: undoes the app's About text, keywords and watermark on a channel that was connected as the
 * adult one by mistake (the parent's personal channel, 2026-12-19). Uses that connection's own token,
 * so it must run before the connection is replaced or forgotten. Best effort, never throws.
 */
export async function undoWrongAdultSetup(settings: YouTubeSettings | null) {
  if (!settings || settings.channelId === ADULT_CHANNEL_ID || !settings.setup) return;
  try {
    const refresh = openToken(settings.token);
    if (!refresh) return;
    const access = await youtubeAccessToken(refresh);
    await clearChannelText(access, ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_KEYWORDS).catch(e => console.error(`undo channel text failed: ${(e as Error).message}`));
    await unsetWatermark(access, settings.channelId).catch(e => console.error(`undo watermark failed: ${(e as Error).message}`));
    console.log(`D-232a: undid the adult channel setup on ${settings.channelId}`);
  } catch (error) {
    console.error(`undo adult setup failed: ${(error as Error).message}`);
  }
}

/**
 * D-232a: when the adult connection points at any channel but @AI-TUTOR-EDU, the app's texts and
 * watermark come back off it and the connection is dropped. Returns true when it did so.
 */
export async function dropWrongAdultChannel(family: string) {
  const settings = await getYouTubeSettings(family, "adult").catch(() => null);
  if (!settings || settings.channelId === ADULT_CHANNEL_ID) return false;
  await undoWrongAdultSetup(settings);
  await forgetYouTube(family, "adult");
  return true;
}
