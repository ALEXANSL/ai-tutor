import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { kindSchema, type GrowthErrorCode, type Kind } from "@/lib/youtube-growth/contracts";
import { myChannel, YouTubeError } from "@/server/youtube/client";
import { getYouTubeSettings, openToken, sealToken } from "@/server/youtube/settings";
import { saveConnection } from "./connection";
import { exchangeGrowthCode, GrowthAuthError, growthAuthorizeUrl } from "./google";

/** Its own cookie, so the Drive and publishing flows on the same callback stay as they are. */
export const GROWTH_COOKIE = "youtube_growth_oauth";
export const GROWTH_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google" } as const;
export const GROWTH_TTL_SECONDS = 600;
const STATE_PREFIX = "ytg_";
/** Tells the flows apart even when the cookie is already gone, as in a repeated callback. */
export const isGrowthState = (state: string | null): state is string => state?.startsWith(STATE_PREFIX) ?? false;

const pendingSchema = z.strictObject({ state: z.string(), verifier: z.string(), kind: kindSchema, familyId: z.string(), userId: z.string(), expiresAt: z.number() });

export interface Actor { familyId: string; userId: string }

/** The sealed cookie ties one consent to this parent, family and channel for ten minutes. */
export async function startConsent(actor: Actor, kind: Kind, redirectUri: string, now = Date.now()): Promise<{ url: string; cookie: string }> {
  if (!GROWTH_FLAGS.read) throw new GrowthAuthError("feature_off");
  if (!await getYouTubeSettings(actor.familyId, kind)) throw new GrowthAuthError("no_channel");
  const state = STATE_PREFIX + randomBytes(24).toString("hex"), verifier = randomBytes(48).toString("base64url");
  const url = growthAuthorizeUrl(redirectUri, state, verifier);
  if (!url) throw new GrowthAuthError("source_unavailable");
  return { url, cookie: sealToken(JSON.stringify({ state, verifier, kind, ...actor, expiresAt: now + GROWTH_TTL_SECONDS * 1000 })) };
}

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

function readPending(cookie: string | undefined, state: string, actor: Actor, now: number) {
  const opened = cookie ? openToken(cookie) : null;
  if (!opened) return null;
  let raw: unknown;
  try { raw = JSON.parse(opened); } catch { return null; }
  const pending = pendingSchema.safeParse(raw).data;
  return pending && same(pending.state, state) && pending.familyId === actor.familyId && pending.userId === actor.userId && now < pending.expiresAt ? pending : null;
}

export type ConsentResult = { ok: true; kind: Kind } | { ok: false; kind: Kind | null; reason: GrowthErrorCode | "denied" | "expired" };

/** Every failure leaves the working key of this channel as it was. */
export async function finishConsent(actor: Actor, input: { cookie: string | undefined; state: string; code: string | null; denied: boolean; redirectUri: string }, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<ConsentResult> {
  const pending = readPending(input.cookie, input.state, actor, now);
  if (!pending) return { ok: false, kind: null, reason: "expired" };
  const { kind, verifier } = pending, fail = (reason: GrowthErrorCode | "denied" | "expired"): ConsentResult => ({ ok: false, kind, reason });
  if (!GROWTH_FLAGS.read) return fail("feature_off");
  if (input.denied) return fail("denied");
  if (!input.code) return fail("expired");
  try {
    const { accessToken, refreshToken } = await exchangeGrowthCode(input.code, verifier, input.redirectUri, fetchImpl);
    const channel = await myChannel(accessToken, fetchImpl);
    const publishing = await getYouTubeSettings(actor.familyId, kind);
    // The refused key is not revoked: that would also end publishing from the same Google account.
    if (!publishing || publishing.channelId !== channel.id) return fail("wrong_channel");
    await saveConnection(actor.familyId, kind, refreshToken, channel);
    return { ok: true, kind };
  } catch (e) {
    if (e instanceof GrowthAuthError) return fail(e.code);
    if (e instanceof YouTubeError) return fail(e.code === "not_found" ? "wrong_channel" : e.code === "quota" ? "quota_exceeded" : "source_unavailable");
    return fail("source_unavailable");
  }
}
