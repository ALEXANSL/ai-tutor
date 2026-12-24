import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import type { Channel, ConnectionView, DisconnectInput, DisconnectReceipt, Kind } from "@/lib/youtube-growth/contracts";
import { forFamily } from "@/server/db/family-scope";
import { getYouTubeSettings, openToken, sealToken } from "@/server/youtube/settings";
import { GrowthAuthError, growthAccessToken, revokeAtGoogle } from "./google";

/**
 * The analytics key lives in its own `jobs` row, so nothing here can touch the publishing rows
 * (`youtube.settings`, `youtube.settings.adult`).
 */
const rowType = (kind: Kind) => `youtube.growth.${kind}`;
interface Stored { version: string; token: string; channelId: string; channelTitle: string; verifiedAt: string; needsAuth?: boolean }

/** Also the parent of every stored Google number: deleting this row deletes them. */
export function connectionId(familyId: string, kind: Kind) {
  const h = createHash("sha256").update(`${familyId}:${rowType(kind)}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function read(familyId: string, kind: Kind): Promise<Stored | null> {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("type", rowType(kind)).eq("id", connectionId(familyId, kind)).maybeSingle<{ payload: Stored | null }>();
  if (error) throw new GrowthAuthError("source_unavailable");
  return data?.payload?.token ? data.payload : null;
}

export async function saveConnection(familyId: string, kind: Kind, refreshToken: string, channel: { id: string; title: string }) {
  const payload: Stored = { version: randomUUID(), token: sealToken(refreshToken), channelId: channel.id, channelTitle: channel.title, verifiedAt: new Date().toISOString() };
  const { error } = await forFamily(familyId).upsert("jobs", [{ id: connectionId(familyId, kind), type: rowType(kind), status: "done", payload }], "id");
  if (error) throw new GrowthAuthError("source_unavailable");
}

export async function connectionView(familyId: string, kind: Kind, canManage: boolean): Promise<ConnectionView> {
  const [stored, publishing] = await Promise.all([read(familyId, kind), getYouTubeSettings(familyId, kind)]);
  const view = (state: ConnectionView["state"]): ConnectionView => ({
    kind, state, canManage, channelTitle: stored?.channelTitle ?? publishing?.channelTitle ?? null, verifiedAt: stored?.verifiedAt ?? null, version: stored?.version ?? null,
  });
  if (!GROWTH_FLAGS.read) return view("off");
  if (!publishing) return view("no_channel");
  if (!stored) return view("not_connected");
  if (stored.channelId !== publishing.channelId) return view("wrong_channel");
  return view(stored.needsAuth ? "needs_auth" : "connected");
}

export interface GrowthAccess { channel: Channel; version: string; accessToken: string }

/** The only way to a key for reading. It works while the channel is still the family's publishing channel. */
export async function openConnection(familyId: string, kind: Kind, fetchImpl: typeof fetch = fetch): Promise<GrowthAccess> {
  if (!GROWTH_FLAGS.read) throw new GrowthAuthError("feature_off");
  const [stored, publishing] = await Promise.all([read(familyId, kind), getYouTubeSettings(familyId, kind)]);
  if (!publishing) throw new GrowthAuthError("no_channel");
  if (!stored) throw new GrowthAuthError("not_connected");
  if (stored.channelId !== publishing.channelId) throw new GrowthAuthError("wrong_channel");
  if (stored.needsAuth) throw new GrowthAuthError("needs_auth");
  const refresh = openToken(stored.token);
  try {
    if (!refresh) throw new GrowthAuthError("needs_auth");
    return { channel: { kind, channelId: stored.channelId }, version: stored.version, accessToken: await growthAccessToken(refresh, fetchImpl) };
  } catch (e) {
    if (e instanceof GrowthAuthError && e.code === "needs_auth") await markNeedsAuth(familyId, kind, stored);
    throw e;
  }
}

/** Only for the version that failed: a connection made in the meantime is left alone. */
async function markNeedsAuth(familyId: string, kind: Kind, stored: Stored) {
  const { error } = await forFamily(familyId).update("jobs", { payload: { ...stored, needsAuth: true } })
    .eq("type", rowType(kind)).eq("id", connectionId(familyId, kind)).eq("payload->>version", stored.version);
  if (error) console.error("growth connection: needs_auth was not saved");
}

/** Ask again after Google has answered. An answer for a key that was switched off or replaced meanwhile must be dropped. */
export async function assertStillCurrent(familyId: string, access: GrowthAccess): Promise<void> {
  const { kind, channelId } = access.channel;
  const [stored, publishing] = await Promise.all([read(familyId, kind), getYouTubeSettings(familyId, kind)]);
  if (!stored) throw new GrowthAuthError("not_connected");
  if (stored.version !== access.version) throw new GrowthAuthError("version_conflict");
  if (stored.channelId !== channelId || publishing?.channelId !== channelId) throw new GrowthAuthError("wrong_channel");
}

/** Works with the center switched off too. */
export async function disconnect(familyId: string, kind: Kind, input: DisconnectInput, fetchImpl: typeof fetch = fetch): Promise<DisconnectReceipt> {
  const stored = await read(familyId, kind);
  if (!stored) throw new GrowthAuthError("not_connected");
  if (stored.version !== input.version) throw new GrowthAuthError("version_conflict");
  let revokedAtGoogle = false;
  if (input.mode === "revoke") {
    // If Google does not answer, the key stays, so the parent can try again.
    const refresh = openToken(stored.token);
    revokedAtGoogle = refresh !== null && await revokeAtGoogle(refresh, fetchImpl);
  }
  const { error } = await forFamily(familyId).delete("jobs").eq("type", rowType(kind)).eq("id", connectionId(familyId, kind)).eq("payload->>version", stored.version);
  if (error) throw new GrowthAuthError("source_unavailable");
  return { kind, mode: input.mode, erasedAt: new Date().toISOString(), revokedAtGoogle };
}
