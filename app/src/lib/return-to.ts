/**
 * D-189 (Alex 2026-12-13): after launching a lesson, «Назад» returns to the exact screen the
 * parent came from (e.g. Friday of the week plan), not to the Майстерня home. The origin
 * travels as `?from=` and is accepted only as a path inside the parent cabinet.
 */
const MAX = 400;

/** The origin path if it is a safe in-cabinet path, otherwise null. */
export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > MAX) return null;
  if (!value.startsWith("/parent")) return null;
  if (value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return null;
  const rest = value.slice("/parent".length);
  if (rest && !/^[/?#]/.test(rest)) return null;
  return value;
}

/** `href` with `from` added (when there is a safe origin). */
export function withReturnTo(href: string, from: string | null | undefined) {
  const safe = safeReturnTo(from);
  if (!safe) return href;
  const [path, hash = ""] = href.split("#", 2);
  return `${path}${path!.includes("?") ? "&" : "?"}from=${encodeURIComponent(safe)}${hash ? `#${hash}` : ""}`;
}

/** A plain-language label for the back link to an origin. */
export function returnLabel(from: string | null): string {
  if (!from) return "← Огляд Майстерні";
  if (from.includes("tab=week")) return "← Назад до розкладу тижня";
  if (from.includes("tab=catalog")) return "← Назад до каталогу";
  if (/^\/parent\/studio\/presentations\/[^/?#]+/.test(from)) return "← Назад до презентації";
  if (from.startsWith("/parent/studio/presentations")) return "← Назад до відео й презентацій";
  if (from.startsWith("/parent/course-studio")) return "← Назад до Майстерні курсів";
  if (from.startsWith("/parent/subjects") || from.startsWith("/parent/courses")) return "← Назад до предмета";
  if (from.startsWith("/parent/studio/new") || /^\/parent\/studio\/[a-f0-9-]{36}/i.test(from)) return "← Назад";
  if (from.startsWith("/parent/studio")) return "← Огляд Майстерні";
  return "← Назад";
}

/** Week-plan origin that scrolls back to the day the lesson belongs to. */
export function weekReturnTo(monday: string | null | undefined, date?: string | null) {
  return `/parent/studio?tab=week${monday ? `&week=${monday}` : ""}${date ? `#day-${date}` : ""}`;
}
