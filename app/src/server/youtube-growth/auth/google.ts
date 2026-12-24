import "server-only";
import { createHash } from "node:crypto";
import { getServerSecret } from "@/server/env";
import type { GrowthErrorCode } from "@/lib/youtube-growth/contracts";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
/** Reading only. The publishing key and its scopes stay as they are. */
export const GROWTH_SCOPES = ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/yt-analytics.readonly"] as const;
const TIMEOUT_MS = 10_000;

/** Carries a safe code and nothing Google said, so it can be logged as it is. */
export class GrowthAuthError extends Error {
  constructor(readonly code: GrowthErrorCode, readonly retryAfterSeconds?: number) { super(code); this.name = "GrowthAuthError"; }
}

function client() {
  const id = getServerSecret("GOOGLE_OAUTH_CLIENT_ID"), secret = getServerSecret("GOOGLE_OAUTH_CLIENT_SECRET");
  return id && secret ? { id, secret } : null;
}

/** Null when the Google client is not configured. */
export function growthAuthorizeUrl(redirectUri: string, state: string, verifier: string): string | null {
  const c = client();
  return c && `${AUTH_URL}?${new URLSearchParams({
    client_id: c.id, redirect_uri: redirectUri, response_type: "code", scope: GROWTH_SCOPES.join(" "),
    access_type: "offline", prompt: "consent select_account", include_granted_scopes: "false", state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })}`;
}

async function post(url: string, body: Record<string, string>, fetchImpl: typeof fetch) {
  let res: Response;
  try {
    res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new GrowthAuthError((e as Error).name === "TimeoutError" ? "timeout" : "source_unavailable");
  }
  return { res, json: await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; scope?: string; error?: string } };
}

async function token(body: Record<string, string>, fetchImpl: typeof fetch) {
  const c = client();
  if (!c) throw new GrowthAuthError("source_unavailable");
  const { res, json } = await post(TOKEN_URL, { ...body, client_id: c.id, client_secret: c.secret }, fetchImpl);
  if (json.error === "invalid_grant") throw new GrowthAuthError("needs_auth");
  if (res.status === 429) throw new GrowthAuthError("rate_limited");
  if (!res.ok || !json.access_token) throw new GrowthAuthError("source_unavailable");
  return { ...json, access_token: json.access_token };
}

export async function exchangeGrowthCode(code: string, verifier: string, redirectUri: string, fetchImpl: typeof fetch = fetch) {
  const json = await token({ code, code_verifier: verifier, redirect_uri: redirectUri, grant_type: "authorization_code" }, fetchImpl);
  const granted = json.scope?.split(" ") ?? [];
  // The parent can untick a permission on Google's page, so what was asked for says nothing.
  if (GROWTH_SCOPES.some(s => !granted.includes(s))) throw new GrowthAuthError("missing_scope");
  if (!json.refresh_token) throw new GrowthAuthError("needs_auth");
  return { accessToken: json.access_token, refreshToken: json.refresh_token };
}

export const growthAccessToken = async (refreshToken: string, fetchImpl: typeof fetch = fetch) =>
  (await token({ refresh_token: refreshToken, grant_type: "refresh_token" }, fetchImpl)).access_token;

/** Ends every permission this Google account gave the app, publishing and Drive included. False: Google had dropped the key already. */
export async function revokeAtGoogle(refreshToken: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const { res, json } = await post(REVOKE_URL, { token: refreshToken }, fetchImpl);
  if (res.ok) return true;
  if (json.error === "invalid_token") return false;
  throw new GrowthAuthError("source_unavailable");
}
