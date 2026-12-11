/**
 * D-185: the app lives at https://aitutorua.com. Page visits to the original
 * production address are sent there, so a bookmark or the installed PWA lands
 * on the new domain. API calls (Telegram webhook, e-school helper sync,
 * background wakes) and the OAuth callback keep working on the old address.
 * Only the exact production host is matched: preview and deployment URLs stay as they are.
 */
export const CANONICAL_ORIGIN = "https://aitutorua.com";
const LEGACY_HOST = "ai-tutor-8zmb.vercel.app";

export function canonicalRedirect(host: string | null, method: string, pathname: string, search: string): string | null {
  if ((host ?? "").toLowerCase() !== LEGACY_HOST) return null;
  // Starting sign-in from an old page must happen on the new domain, where the session will live (307 keeps the POST).
  if (pathname === "/auth/login") return `${CANONICAL_ORIGIN}${pathname}${search}`;
  if (method !== "GET" && method !== "HEAD") return null;
  if (pathname.startsWith("/api/") || pathname === "/api" || pathname.startsWith("/auth/")) return null;
  return `${CANONICAL_ORIGIN}${pathname}${search}`;
}

/**
 * When Supabase does not accept the requested redirect it falls back to the Site URL
 * (https://aitutorua.com/?code=…). Hand such a landing to the OAuth callback so sign-in still
 * completes instead of bouncing back to the login page.
 */
export function strayOAuthReturn(pathname: string, params: URLSearchParams): string | null {
  if (pathname.startsWith("/auth/") || pathname.startsWith("/api/")) return null;
  const code = params.get("code");
  if (code && /^[A-Za-z0-9._-]{8,512}$/.test(code)) return `/auth/callback?code=${encodeURIComponent(code)}`;
  if (params.get("error_description") || (params.get("error") && pathname === "/")) return "/login?error=auth";
  return null;
}
