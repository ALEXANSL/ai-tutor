/** D-170: shared shapes of the child's «Відеотека» and of subject-wide videos. */

export const SUBJECT_VIDEO_ROLES = { extra: "Додатковий матеріал", summary: "Підсумковий матеріал" } as const;
export type SubjectVideoRole = keyof typeof SUBJECT_VIDEO_ROLES;

/** Categories of the child's video library, in the order the chips are shown. */
export const VIDEO_CATEGORIES = {
  lessons: "🎓 Відеоуроки",
  subject: "⭐ Підсумки й додаткові",
  courses: "🔭 Пізнавальні курси",
  series: "📺 Пізнавальні серії",
  cartoons: "🦖 Мультфільми",
} as const;
export type VideoCategory = keyof typeof VIDEO_CATEGORIES;

export interface ChildVideoItem {
  /** Uploaded file (`video_lessons` row or subject-wide video) or an external link (scenario episode). */
  id: string;
  source: "file" | "link";
  title: string;
  /** Subject/course name or the series title. */
  group: string;
  groupId: string;
  category: VideoCategory;
  /** Short note under the title, e.g. «Підсумковий матеріал» or «Серія 2». */
  note: string | null;
  url?: string;
  createdAt: string;
}

/** A YouTube link can play inside the app; any other link opens in a new tab. */
export function youtubeEmbed(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] ?? null;
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (u.pathname === "/watch") id = u.searchParams.get("v");
      else { const m = /^\/(?:embed|shorts|live)\/([^/?#]+)/.exec(u.pathname); id = m?.[1] ?? null; }
    }
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?rel=0` : null;
  } catch { return null; }
}

export function isSafeLink(url: string) {
  try { return new URL(url).protocol === "https:"; } catch { return false; }
}
