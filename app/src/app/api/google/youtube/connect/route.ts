import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireParentAccount } from "@/server/auth/guards";
import { getAppBaseUrl } from "@/server/env";
import { youtubeAuthorizeUrl, YOUTUBE_STATE_COOKIE } from "@/server/youtube/client";

/**
 * "Підключити YouTube" (ADR-054): the parent's own Google session only, like the
 * Drive connector. Google sends the parent back to the Drive callback URL, which
 * is already registered in the OAuth client, so no new redirect URI is needed;
 * the callback tells the two flows apart by this cookie.
 */
export async function GET(request: NextRequest) {
  await requireParentAccount();
  const base = getAppBaseUrl(request.nextUrl.origin);
  const state = randomBytes(24).toString("hex");
  const url = youtubeAuthorizeUrl(`${base}/api/google/drive/callback`, state);
  const res = NextResponse.redirect(url ?? `${base}/parent/settings?youtube_error=not_configured`, 303);
  if (url) res.cookies.set(YOUTUBE_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/api/google" });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
