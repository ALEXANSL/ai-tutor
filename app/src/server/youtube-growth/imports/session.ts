import "server-only";
import type { NextRequest } from "next/server";

/** Ties a preview to the browser that made it. As long as a preview lives. */
export const IMPORT_COOKIE = "youtube_growth_import";
export const IMPORT_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "strict", path: "/api/parent/youtube-growth", maxAge: 3600 } as const;
export function importSession(request: NextRequest): string | null {
  const value = request.cookies.get(IMPORT_COOKIE)?.value;
  return value && /^[\w-]{43}$/.test(value) ? value : null;
}
