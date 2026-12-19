import "server-only";
import { ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_KEYWORDS, ADULT_CHANNEL_SETUP_VERSION } from "@/lib/adult-channel";
import { setChannelTrailer, setWatermark, tuneChannelSearch, youtubeAccessToken } from "./client";
import { EDU_WATERMARK_PNG_BASE64 } from "./edu-watermark";
import { getYouTubeSettings, openToken, updateYouTubeSettings } from "./settings";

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
  // A refused step is tried again at most once a day, not on every upload step.
  const fresh = settings.setup?.version === ADULT_CHANNEL_SETUP_VERSION && (!settings.setup.error || Date.now() - Date.parse(settings.setup.at) < 24 * 3600_000);
  if (!force && fresh) return settings.setup;
  const refresh = openToken(settings.token);
  if (!refresh) return null;
  const errors: string[] = [];
  try {
    const access = await youtubeAccessToken(refresh);
    await tuneChannelSearch(access, ADULT_CHANNEL_KEYWORDS, ADULT_CHANNEL_ABOUT).catch(e => { errors.push(`опис каналу: ${(e as Error).message}`); });
    const png = Uint8Array.from(Buffer.from(EDU_WATERMARK_PNG_BASE64, "base64"));
    await setWatermark(access, settings.channelId, png).catch(e => { errors.push(`водяний знак: ${(e as Error).message}`); });
  } catch (error) {
    errors.push(`доступ до каналу: ${(error as Error).message}`);
  }
  const setup = { ...(settings.setup ?? {}), version: ADULT_CHANNEL_SETUP_VERSION, at: new Date().toISOString(), error: errors.length ? errors.join("; ").slice(0, 500) : undefined };
  await updateYouTubeSettings(family, { setup }, "adult");
  if (errors.length) console.error(`adult channel setup: ${setup.error}`);
  return setup;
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
