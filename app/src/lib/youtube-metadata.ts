/**
 * ADR-054: what a narrated lesson looks like on the family's YouTube channel.
 * Pure functions (no I/O) so the rules are unit-tested: title, description,
 * tags and which existing playlist a subject belongs to.
 */

export type YouTubePrivacy = "public" | "unlisted" | "private";
export const YOUTUBE_PRIVACY: YouTubePrivacy[] = ["public", "unlisted", "private"];
export const YOUTUBE_PRIVACY_LABELS: Record<YouTubePrivacy, string> = {
  public: "Публічні (видно всім на каналі)",
  unlisted: "За посиланням (не видно на каналі й у пошуку)",
  private: "Приватні (бачите лише ви)",
};

/** YouTube refuses "<" and ">" in titles and descriptions and cuts titles at 100 characters. */
function clean(text: string) {
  return text.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
}

export function videoTitle(title: string) {
  const text = clean(title) || "Урок";
  return text.length <= 100 ? text : `${text.slice(0, 99).trimEnd()}…`;
}

export interface LessonForDescription {
  title: string;
  subject: string | null;
  /** Slide headings in order; the first one is usually the title slide. */
  headings: string[];
  /** One key idea per slide, in order (may be empty for uploaded decks). */
  takeaways: string[];
}

const DESCRIPTION_LIMIT = 4800; // YouTube's limit is 5000 bytes; Cyrillic counts as 2 bytes, see utf8Cut.

function utf8Cut(text: string, bytes: number) {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length <= bytes) return text;
  let out = "";
  for (const line of text.split("\n")) {
    const next = out ? `${out}\n${line}` : line;
    if (encoder.encode(next).length > bytes - 4) break;
    out = next;
  }
  return `${out}\n…`;
}

export function videoDescription(lesson: LessonForDescription & { grade?: number | null }) {
  const title = clean(lesson.title).toLowerCase();
  const headings = lesson.headings.map(clean).filter(h => h && h.toLowerCase() !== title);
  const takeaways = lesson.takeaways.map(clean).filter(Boolean);
  const parts = [
    `${clean(lesson.title)}${lesson.subject ? ` — урок з предмета «${prettySubject(lesson.subject)}»` : ""}${lesson.grade ? `, ${lesson.grade} клас` : ""}.`,
    takeaways.length ? `Головне з уроку:\n${takeaways.slice(0, 8).map(t => `• ${t}`).join("\n")}` : "",
    headings.length ? `Про що урок:\n${headings.map((h, i) => `${i + 1}. ${h}`).join("\n")}` : "",
    "Урок з ілюстраціями й озвученням для учнів, за програмою Нової української школи (НУШ).",
  ].filter(Boolean);
  return utf8Cut(parts.join("\n\n"), DESCRIPTION_LIMIT);
}

export function videoTags(title: string, subject: string | null, grade?: number | null) {
  const tags = [subject ? prettySubject(subject) : "", grade ? `${grade} клас` : "", "урок", "НУШ", "українською", clean(title)].filter(Boolean);
  const out: string[] = [];
  let length = 0;
  for (const tag of tags) {
    const t = tag.slice(0, 60);
    if (out.includes(t) || length + t.length + 2 > 480) continue;
    out.push(t);
    length += t.length + 2;
  }
  return out;
}

/** Letters only, lower case, without a grade or "НУШ": "УКРАЇНСЬКА ЛІТЕРАТУРА N КЛАС НУШ" -> "українськалітература". */
export function playlistKey(name: string) {
  return name.toLowerCase()
    .replace(/\d+\s*-?\s*(й\s*)?клас\p{L}*/gu, " ")
    .replace(/(^|[^\p{L}])нуш(?=$|[^\p{L}])/gu, "$1 ")
    .replace(/[^\p{L}]+/gu, "");
}

/** The grade written in a playlist title ("Історія · N клас", "… N КЛАС НУШ"), if any. */
export function playlistGrade(title: string): number | undefined {
  const m = title.toLowerCase().match(/(\d{1,2})\s*-?\s*(?:й\s*)?клас/u);
  return m ? Number(m[1]) : undefined;
}

/** The playlist a subject's lessons of this grade go to: the parent's own playlist with
 * the same subject (any case, with or without a grade) is reused instead of a duplicate;
 * a playlist of another grade never is. */
export function matchPlaylist<T extends { id: string; title: string }>(subject: string, grade: number | null, playlists: T[]): T | undefined {
  const key = playlistKey(subject);
  if (!key) return undefined;
  const sameGrade = playlists.filter(p => { const g = playlistGrade(p.title); return g === undefined || grade === null || g === grade; });
  const graded = (list: T[]) => list.find(p => playlistGrade(p.title) === grade) ?? list[0];
  const exact = sameGrade.filter(p => playlistKey(p.title) === key);
  if (exact.length) return graded(exact);
  const near = sameGrade.filter(p => { const k = playlistKey(p.title); return k.length >= 4 && (key.startsWith(k) || k.startsWith(key)); });
  return near.length ? graded(near) : undefined;
}

/** "ІСТОРІЯ" -> "Історія"; names already in mixed case stay as they are. */
export function prettySubject(name: string) {
  const text = clean(name);
  return text === text.toUpperCase() ? text.charAt(0) + text.slice(1).toLowerCase() : text;
}

export function playlistTitle(subject: string, grade: number | null) {
  return videoTitle(grade ? `${prettySubject(subject)} · ${grade} клас` : prettySubject(subject));
}

export function sectionTitle(grade: number) {
  return `${grade} клас`;
}
