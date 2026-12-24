import { NextResponse, type NextRequest } from "next/server";
import { getAppBaseUrl } from "@/server/env";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { GROWTH_COOKIE, GROWTH_COOKIE_OPTIONS, GROWTH_TTL_SECONDS, startConsent } from "@/server/youtube-growth/auth/flow";
import { growthFailure, growthManager, parseKind } from "@/server/youtube-growth/auth/http";
import { sameOrigin } from "@/server/voice/http";

export const dynamic = "force-dynamic";

/** «Підключити аналітику»: a form post that goes on to Google. The answer comes to the registered Drive callback. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  try {
    if (!sameOrigin(request)) throw new GrowthAuthError("forbidden");
    const actor = await growthManager();
    const kind = parseKind((await params).kind);
    const { url, cookie } = await startConsent(actor, kind, `${getAppBaseUrl(request.nextUrl.origin)}/api/google/drive/callback`);
    const res = NextResponse.redirect(url, 303);
    res.cookies.set(GROWTH_COOKIE, cookie, { ...GROWTH_COOKIE_OPTIONS, maxAge: GROWTH_TTL_SECONDS });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (e) {
    const failure = growthFailure(e);
    // A form post shows whatever comes back, so a parent gets the page with an explanation instead of JSON.
    if (!(e instanceof GrowthAuthError) || ["signed_out", "forbidden", "not_found"].includes(e.code)) return failure;
    const back = new URLSearchParams({ kind: (await params).kind, analytics_error: e.code });
    return NextResponse.redirect(`${getAppBaseUrl(request.nextUrl.origin)}/parent/youtube-growth?${back}`, 303);
  }
}
