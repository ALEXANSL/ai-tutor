import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireParentAccount } from "@/server/auth/guards";
import { getAppBaseUrl } from "@/server/env";
import { connectGoogleDrive, STATE_COOKIE } from "@/server/drive/oauth";
import { getServiceAccountEmail } from "@/server/drive/service";
import { DriveError } from "@/server/drive/google";
import { YOUTUBE_CHANNEL_COOKIE, YOUTUBE_STATE_COOKIE, YouTubeError } from "@/server/youtube/client";
import { connectYouTube } from "@/server/youtube/connect";
import { keepChannelTidy } from "@/server/youtube/agent";
import { finishConsent, GROWTH_COOKIE, GROWTH_COOKIE_OPTIONS, isGrowthState } from "@/server/youtube-growth/auth/flow";

function statesMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Google redirects the parent back here after consent (ADR-024). Exchanges
 * the code, stores the refresh token, creates + auto-shares the "Мої книги"
 * folder, then sends the parent back to Settings with a status the page
 * turns into a concrete message (BUG-005 pattern — never a generic failure).
 */
export async function GET(request: NextRequest) {
  const { familyId, ctx } = await requireParentAccount();
  const base = getAppBaseUrl(request.nextUrl.origin);
  const to = (query: string) => {
    const res = NextResponse.redirect(`${base}/parent/settings?${query}`, 303);
    res.cookies.delete(STATE_COOKIE);
    res.headers.set("Cache-Control", "no-store");
    return res;
  };

  const params = request.nextUrl.searchParams;
  // YTGC T14: the read-only analytics consent has its own state and cookie, and leaves the two flows below alone.
  const growthState = params.get("state");
  if (isGrowthState(growthState)) {
    const result = await finishConsent({ familyId, userId: ctx.appUserId }, {
      cookie: request.cookies.get(GROWTH_COOKIE)?.value, state: growthState, code: params.get("code"),
      denied: params.has("error"), redirectUri: `${base}/api/google/drive/callback`,
    });
    if (!result.ok) console.error("youtube growth consent", { reason: result.reason });
    const query = new URLSearchParams({ ...(result.kind ? { kind: result.kind } : {}), ...(result.ok ? { analytics: "connected" } : { analytics_error: result.reason }) });
    const res = NextResponse.redirect(`${base}/parent/youtube-growth?${query}`, 303);
    res.cookies.set(GROWTH_COOKIE, "", { ...GROWTH_COOKIE_OPTIONS, maxAge: 0 });
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
  // ADR-054: the YouTube consent comes back to this same registered URL.
  const youtubeState = request.cookies.get(YOUTUBE_STATE_COOKIE)?.value;
  const state0 = params.get("state");
  if (youtubeState && state0 && statesMatch(state0, youtubeState)) {
    // D-169: the channel lives in the «Майстерня YouTube».
    const back = (query: string) => {
      const res = NextResponse.redirect(`${base}/parent/youtube?${query}`, 303);
      res.cookies.delete(STATE_COOKIE);
      res.headers.set("Cache-Control", "no-store");
      res.cookies.set(YOUTUBE_STATE_COOKIE, "", { path: "/api/google", maxAge: 0 });
      res.cookies.set(YOUTUBE_CHANNEL_COOKIE, "", { path: "/api/google", maxAge: 0 });
      return res;
    };
    const kind = request.cookies.get(YOUTUBE_CHANNEL_COOKIE)?.value === "adult" ? "adult" as const : "kids" as const;
    if (params.get("error")) return back("youtube_error=denied");
    const code = params.get("code");
    if (!code) return back("youtube_error=state");
    try {
      await connectYouTube(familyId, code, `${base}/api/google/drive/callback`, kind);
    } catch (e) {
      console.error(`connectYouTube failed: ${(e as Error).name}: ${(e as Error).message}`);
      const kind = e instanceof YouTubeError ? e.code : "failed";
      // D-232a: the adult courses go only to @AI-TUTOR-EDU.
      if (kind === "wrong_channel") return back("youtube_error=wrong_adult_channel#adult-channel");
      return back(`youtube_error=${kind === "not_found" ? "no_channel" : kind === "not_configured" ? "not_configured" : kind === "revoked" ? "scope" : "failed"}`);
    }
    // D-228: the adult courses channel has no children's tidy-up; its modules go up from the course page.
    if (kind === "adult") return back("youtube=connected_adult#adult-channel");
    // D-150: the channel is tidied at once, the parent presses nothing.
    await keepChannelTidy(familyId);
    return back("youtube=connected");
  }

  if (params.get("error")) return to("drive_error=denied");

  const code = params.get("code");
  const state = params.get("state");
  const cookieState = request.cookies.get(STATE_COOKIE)?.value;
  if (!code || !state || !cookieState || !statesMatch(state, cookieState)) return to("drive_error=state");

  try {
    await connectGoogleDrive(familyId, code, `${base}/api/google/drive/callback`, getServiceAccountEmail());
  } catch (e) {
    console.error(`connectGoogleDrive failed: ${(e as Error).name}: ${(e as Error).message}`);
    const errCode = e instanceof DriveError ? e.code : "http";
    return to(`drive_error=${errCode === "not_configured" ? "not_configured" : "failed"}`);
  }
  return to("drive=connected");
}
