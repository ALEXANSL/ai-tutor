import "server-only";
import { setUpAdultChannel } from "./adult-channel";
import { exchangeYouTubeCode, myChannel, YouTubeError } from "./client";
import { getYouTubeSettings, saveYouTubeSettings, sealToken, type YouTubeChannelKind } from "./settings";

/** ADR-054: finish the consent: keep the refresh token (encrypted) and the channel it belongs to.
 * D-228: `adult` is the adult courses channel (its own row, its own playlists, subtitles allowed). */
export async function connectYouTube(familyId: string, code: string, redirectUri: string, kind: YouTubeChannelKind = "kids") {
  const { accessToken, refreshToken } = await exchangeYouTubeCode(code, redirectUri);
  const channel = await myChannel(accessToken);
  // The two channels must stay apart: children's lessons never go to the adult one and back.
  const other = await getYouTubeSettings(familyId, kind === "adult" ? "kids" : "adult").catch(() => null);
  if (other?.channelId === channel.id) throw new YouTubeError("This channel is already connected for the other audience", "failed");
  const previous = await getYouTubeSettings(familyId, kind).catch(() => null);
  const sameChannel = previous?.channelId === channel.id;
  await saveYouTubeSettings(familyId, {
    token: sealToken(refreshToken),
    channelId: channel.id,
    channelTitle: channel.title,
    channelHandle: channel.handle,
    connectedAt: new Date().toISOString(),
    auto: previous?.auto ?? true,
    privacy: previous?.privacy ?? "public",
    playlists: sameChannel ? previous!.playlists : {},
    ...(kind === "adult" && sameChannel && previous?.courses ? { courses: previous.courses } : {}),
  }, kind);
  // D-232: the adult channel gets its About, keywords and watermark right away (best effort).
  if (kind === "adult") await setUpAdultChannel(familyId, true).catch(e => console.error(`adult channel setup failed: ${(e as Error).message}`));
  return channel;
}
