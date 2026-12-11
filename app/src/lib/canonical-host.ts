/**
 * D-185: the app lives at https://aitutorua.com. Page visits to the original
 * production address are sent there, so a bookmark or the installed PWA lands
 * on the new domain. API calls (Telegram webhook, e-school helper sync,
 * background wakes) and auth routes keep working on the old address.
 * Only the exact production host is matched: preview and deployment URLs stay as they are.
 */
export const CANONICAL_ORIGIN = "https://aitutorua.com";
const LEGACY_HOST = "ai-tutor-8zmb.vercel.app";

export function canonicalRedirect(host: string | null, method: string, pathname: string, search: string): string | null {
  if ((host ?? "").toLowerCase() !== LEGACY_HOST) return null;
  if (method !== "GET" && method !== "HEAD") return null;
  if (pathname.startsWith("/api/") || pathname === "/api" || pathname.startsWith("/auth/")) return null;
  return `${CANONICAL_ORIGIN}${pathname}${search}`;
}
