import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { canonicalRedirect, strayOAuthReturn } from "@/lib/canonical-host";

/**
 * Refreshes the Supabase session cookie on every request (so the child stays
 * signed in on the installed PWA — US-1.2 KP-1). Authorization is NOT done
 * here: every page and action checks the role on the server (guards.ts).
 */
export async function proxy(request: NextRequest) {
  const moved = canonicalRedirect(request.headers.get("host"), request.method, request.nextUrl.pathname, request.nextUrl.search);
  if (moved) return NextResponse.redirect(moved, 307);
  const stray = strayOAuthReturn(request.nextUrl.pathname, request.nextUrl.searchParams);
  if (stray) return NextResponse.redirect(new URL(stray, request.nextUrl.origin), 303);
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return response;
  // A background prefetch does not need its own session refresh: the real visit refreshes it.
  if (request.headers.get("next-router-prefetch") || request.headers.get("purpose") === "prefetch") return response;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });
  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: [
    "/((?!_vercel|api/version|_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|swe-worker|offline|.*\\.(?:png|svg|jpg|jpeg|webp|ico)$).*)",
  ],
};
