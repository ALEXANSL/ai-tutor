import "server-only";
import { exchangeYouTubeCode, myChannel } from "./client";
import { getYouTubeSettings, saveYouTubeSettings, sealToken } from "./settings";

/** ADR-054: finish the consent: keep the refresh token (encrypted) and the channel it belongs to. */
export async function connectYouTube(familyId: string, code: string, redirectUri: string) {
  const { accessToken, refreshToken } = await exchangeYouTubeCode(code, redirectUri);
  const channel = await myChannel(accessToken);
  const previous = await getYouTubeSettings(familyId).catch(() => null);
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
  });
  return channel;
}
