/**
 * ADR-054: what a narrated lesson looks like on the family's YouTube channel.
 * Pure functions (no I/O) so the rules are unit-tested: title, description,
 * tags and which existing playlist a subject belongs to.
 */
import { subscribeUrl } from "./subscribe-call";

export type YouTubePrivacy = "public" | "unlisted" | "private";
export const YOUTUBE_PRIVACY: YouTubePrivacy[] = ["public", "unlisted", "private"];
export const YOUTUBE_PRIVACY_LABELS: Record<YouTubePrivacy, string> = {
  public: "Публічні (видно всім на каналі)",
  unlisted: "За посиланням (не видно на каналі й у пошуку)",
  private: "Приватні (бачите лише ви)",
};

/** Textbook paragraph numbers ("§ 17.", "(§ 17–18)", "параграф 17") differ between textbooks and
 * schools, so they never reach the channel (Alex 2026-12-05). One line at a time, line breaks kept. */
/** D-173: page references of a textbook or workbook («с. 23», «сторінки 68–69») never reach the channel either. */
const PAGE_LABEL = /\(?\s*(?:(?<!\p{L})(?:с|ст|стор)\.\s*|(?<!\p{L})сторінк\p{L}*\s*)№?\s*\d+(?:\s*[,–—-]\s*\d+)*\s*\)?/giu;
export function withoutParagraphNumbers(text: string) {
  return text.split("\n").map(line => line
    .replace(/\(\s*(§+|(?<!\p{L})параграф\p{L}*)\s*№?\s*\d+(\s*[,–—-]\s*\d+)*\s*\)/giu, " ")
    .replace(/(§+|(?<!\p{L})параграф\p{L}*)\s*№?\s*\d+(\s*[,–—-]\s*\d+)*(\s*[.:,](?=\s))?/giu, " ")
    .replace(PAGE_LABEL, " ")
    .replace(/[ \t]{2,}/g, " ").replace(/\s+([.,:;!?])/g, "$1").trim()).join("\n");
}

/** YouTube refuses "<" and ">" in titles and descriptions and cuts titles at 100 characters. */
function clean(text: string) {
  return withoutParagraphNumbers(text.replace(/[<>]/g, "").replace(/\s+/g, " ")).replace(/^[\s.:,\-–—]+/u, "").trim();
}

export function videoTitle(title: string) {
  // File-style names ("Урок_17_Хмарна_Безпека") read badly on the channel.
  // Lessons are not numbered on the channel (Alex 2026-12-04): "Урок 19. Від слайда…" → "Від слайда…",
  // and neither are textbook paragraphs (Alex 2026-12-05): "§ 17. Життя…" → "Життя…".
  const plain = title.replace(/[<>]/g, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  const spaced = clean(plain);
  // Alex 2026-12-15: nobody searches YouTube for "урок 1", wherever it stands: "Хмарна безпека. Урок 1",
  // "HTML (урок 2)", "Урок 3 — Теги" all lose the number.
  const unnumbered = spaced
    .replace(/^урок\s*№?\s*\d+[a-zа-я]?\s*[.:,\-–—)]*\s*/iu, "")
    .replace(/\s*\(\s*урок\s*№?\s*\d+[a-zа-я]?\s*\)/giu, "")
    .replace(/(?<!\p{L})урок\s*№?\s*\d+[a-zа-я]?(?![\p{L}\d])/giu, " ")
    .replace(/\s+([.,:;!?])/g, "$1").replace(/([.,:;—–-])(\s*[.,:;—–-])+/g, "$1")
    .replace(/^[\s.:,;\-–—|]+|[\s.:,;\-–—|]+$/gu, "").replace(/\s{2,}/g, " ").trim();
  const text = (unnumbered && unnumbered !== plain ? unnumbered.charAt(0).toUpperCase() + unnumbered.slice(1) : spaced) || "Урок";
  return text.length <= 100 ? text : `${text.slice(0, 99).trimEnd()}…`;
}

/** The writer's title, guarded: no school-specific numbering, no subject/grade tail, short enough. */
export function cleanWrittenTitle(title: string | undefined) {
  const t = videoTitle((title ?? "").replace(/["«»]/g, "").replace(/\s+\|\s+[^|]*$/u, ""));
  if (t === "Урок" || t.length < 8 || t.length > 90) return "";
  if (/(діагностичн|контрольн|самостійн)\p{L}*\s+(робот\p{L}*\s*)?№?\s*\d/iu.test(t)) return "";
  return t;
}

/** The words people type into search ("історія N клас") go into the title (Alex 2026-12-04:
 * reach more children): "Природа Давньої Греції | Історія N клас", when it fits in 100 characters. */
export function searchTitle(title: string, subject: string | null, grade?: number | null) {
  let base = videoTitle(title.replace(/\s+\|\s+[^|]*$/u, ""));
  if (!subject) return base;
  // "Моя перша вебсторінка HTML — інформатика, N-й клас" would end up with the subject twice.
  const named = prettySubject(subject).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const doubled = new RegExp(`\\s*[—–\\-,:(]\\s*${named}\\s*,?\\s*(\\d+\\s*клас\\p{L}*)?\\s*\\)?\\s*$`, "iu");
  const trimmed = base.replace(doubled, "").trim();
  if (trimmed.length >= 8) base = trimmed;
  const tail = `${prettySubject(subject)}${grade ? ` ${grade} клас` : ""}`;
  const withTail = `${base} | ${tail}`;
  return withTail.length <= 100 ? withTail : base;
}

/** Search phrases of a subject and grade: what parents and children type on YouTube. */
export function searchPhrases(subject: string | null, grade?: number | null) {
  if (!subject) return ["відеоурок", "урок українською"];
  const s = prettySubject(subject);
  const low = s.toLowerCase();
  const g = grade ? ` ${grade} клас` : "";
  return [`${low}${g}`, `${low}${g} відеоурок`, `${low} для дітей`, `${low} українською`, ...(grade ? [`${grade} клас`] : []), "відеоурок", "дистанційне навчання", "українська школа за кордоном"];
}

/** A playlist's description: what it is, for whom, and the search phrases in plain sentences. */
export function playlistDescription(subject: string, grade: number | null) {
  const s = prettySubject(subject);
  const g = grade ? `${grade} клас` : "";
  return [
    `Відеоуроки з предмета «${s}» українською${g ? ` для учнів, ${g}` : ""}.`,
    `Кожен урок — коротка презентація з ілюстраціями, картами й озвученням: тему пояснено просто, з прикладами й головними висновками. Підходить, щоб повторити пропущене, підготуватися до уроку або вчитися дистанційно.`,
    FAMILY_STORY,
    `${s.toLowerCase()}${g ? ` ${g}` : ""} · ${s.toLowerCase()} українською · відеоуроки для дітей`,
  ].join("\n\n");
}

/** Channel keywords for search (YouTube Studio → Settings → Channel → Keywords). */
export function channelKeywords(subjects: string[], grade: number | null) {
  const g = grade ? ` ${grade} клас` : "";
  return [...new Set(["відеоуроки", "уроки українською", "українські діти за кордоном", "дистанційне навчання", "уроки для дітей", ...(grade ? [`${grade} клас`] : []), ...subjects.map(s => `${prettySubject(s).toLowerCase()}${g}`)])];
}

export interface LessonForDescription {
  title: string;
  subject: string | null;
  /** Slide headings in order; the first one is usually the title slide. */
  headings: string[];
  /** One key idea per slide, in order (may be empty for uploaded decks). */
  takeaways: string[];
}

/** Alex 2026-12-04: no "за програмою НУШ" claim (he is a parent, not a teacher); his story instead. */
export const NOT_OFFICIAL = "Матеріали не є офіційним джерелом освіти й не замінюють підручника та вчителя.";
export const FAMILY_STORY = `Ці уроки створює тато для своєї доньки, а потім з радістю ділиться ними з українськими дітьми по всьому світу, які зараз не мають доступу до української школи. ${NOT_OFFICIAL}`;
const AUTO_FOOTER = FAMILY_STORY;
/** Alex 2026-12-08: the channel's own mailbox for viewers' feedback, and a reminder to subscribe. */
export const FEEDBACK_EMAIL = "aitutorua@gmail.com";
export const SUBSCRIBE_LINE = `Підписуйтеся на канал, щоб не пропустити нові уроки: ${subscribeUrl("AI-TUTOR-UA")}`;
export const FEEDBACK_LINE = `Побажання, ідеї нових тем і зауваження пишіть на ${FEEDBACK_EMAIL}`;
/** The footer of descriptions written before 2026-12-04 (still recognised as "thin"). */
const OLD_FOOTER = "Урок з ілюстраціями й озвученням для учнів, за програмою Нової української школи (НУШ).";

/** A description this app wrote without the lesson plan: may be replaced once the plan is found. */
export function isThinAutoDescription(text: string | undefined) {
  return !!text && (text.includes(AUTO_FOOTER) || text.includes(OLD_FOOTER)) && !text.includes("Про що урок:") && !text.includes(LEARN_HEADING);
}

const LEARN_HEADING = "Що ви дізнаєтесь:";

/** D-151: what the description writer returns (see prompts/deck_team.md `## youtube_description`). */
export interface WrittenDescription {
  title?: string;
  hook: string;
  learn: string[];
  terms: { term: string; meaning: string }[];
  forAdults: string;
  hashtags: string[];
  tags: string[];
}

/** A rich, searchable description: hook, what the child learns, key terms, a line for parents and teachers, hashtags. */
export function richDescription(lesson: { title: string; subject: string | null; grade?: number | null }, w: WrittenDescription) {
  const hashtags = [...new Set(w.hashtags.map(h => `#${h.replace(/[^\p{L}\d_]/gu, "")}`).filter(h => h.length > 2))].slice(0, 5);
  const parts = [
    `${clean(lesson.title)}${lesson.subject ? ` — урок з предмета «${prettySubject(lesson.subject)}»` : ""}${lesson.grade ? `, ${lesson.grade} клас` : ""}.`,
    clean(w.hook),
    w.learn.length ? `${LEARN_HEADING}\n${w.learn.map(clean).filter(Boolean).slice(0, 8).map(t => `• ${t}`).join("\n")}` : "",
    w.terms.length ? `Ключові поняття:\n${w.terms.slice(0, 8).map(t => `• ${clean(t.term)} — ${clean(t.meaning)}`).join("\n")}` : "",
    clean(w.forAdults),
    AUTO_FOOTER,
    hashtags.join(" "),
  ].filter(Boolean);
  return utf8Cut(parts.join("\n\n"), DESCRIPTION_LIMIT);
}

function words(text: string) {
  return new Set(text.toLowerCase().split(/[^\p{L}\d]+/u).filter(w => w.length > 2));
}

/** Two titles name the same lesson on the channel when this key is equal (case, "_" and punctuation aside). */
export function titleKey(title: string) {
  return title.replace(/\s+\|\s+[^|]*$/u, "").toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean).join(" ");
}

const stems = (text: string) => new Set(text.replace(/\s+\|\s+[^|]*$/u, "").toLowerCase().replace(/[’ʼ'`]/g, "")
  .split(/[^\p{L}\d]+/u).filter(w => w.length >= 4).map(w => w.slice(0, 5)));

/** Alex 2026-12-08: two videos whose titles say almost the same thing ("Як утворюється вітер…" twice). */
export function similarTitles(a: string, b: string) {
  const x = stems(a), y = stems(b);
  if (!x.size || !y.size) return false;
  const shared = [...x].filter(w => y.has(w)).length;
  return shared / new Set([...x, ...y]).size >= 0.5 || shared / Math.min(x.size, y.size) >= 0.8;
}

/** Two lessons are the same content when most slide headings of the shorter one appear in the other. */
export function sameLessonContent(a: string[], b: string[]) {
  const key = (h: string) => [...stems(h)].sort().join(" ");
  const x = a.map(key).filter(Boolean), y = new Set(b.map(key).filter(Boolean));
  if (x.length < 3 || y.size < 3) return false;
  const [short, long] = x.length <= y.size ? [x, y] : [[...y], new Set(x)];
  return short.filter(h => long.has(h)).length / short.length >= 0.7;
}

/**
 * The same lesson uploaded more than once (two versions of one topic, both passed the check):
 * the newest copy stays, the older public/unlisted ones are retired. Private videos are ignored.
 */
export function duplicateUploads<T extends { id: string; snippet: { title: string; publishedAt?: string }; status: { privacyStatus: string } }>(videos: T[]) {
  const groups = new Map<string, T[]>();
  for (const v of videos) {
    if (v.status.privacyStatus === "private") continue;
    const key = titleKey(v.snippet.title);
    if (key) groups.set(key, [...groups.get(key) ?? [], v]);
  }
  const out: { keep: T; retire: T[] }[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => (b.snippet.publishedAt ?? "").localeCompare(a.snippet.publishedAt ?? ""));
    out.push({ keep: sorted[0]!, retire: sorted.slice(1) });
  }
  return out;
}

/** The lesson a hand-uploaded video is: titles may differ in case, author names or extra words. */
export function matchLesson<T extends { title: string }>(videoTitle: string, lessons: T[]): T | undefined {
  const v = words(videoTitle);
  let best: { lesson: T; score: number } | undefined;
  for (const lesson of lessons) {
    const l = words(lesson.title);
    if (!v.size || !l.size) continue;
    const shared = [...v].filter(w => l.has(w)).length;
    const score = shared / Math.min(v.size, l.size);
    if (score >= 0.75 && (!best || score > best.score)) best = { lesson, score };
  }
  return best?.lesson;
}

export const DESCRIPTION_LIMIT = 4800; // YouTube's limit is 5000 bytes; Cyrillic counts as 2 bytes, see utf8Cut.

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

/** The description ending with the subscribe reminder and the feedback mailbox (added once, within the limit). */
export function withChannelFooter(description: string) {
  const text = description.trim();
  const missing = [text.includes("Підписуйтеся на канал") ? "" : SUBSCRIBE_LINE, text.includes(FEEDBACK_EMAIL) ? "" : FEEDBACK_LINE].filter(Boolean);
  if (!missing.length) return description;
  const footer = missing.join("\n");
  const room = DESCRIPTION_LIMIT - new TextEncoder().encode(footer).length - 4;
  return [utf8Cut(text, room), footer].filter(Boolean).join("\n\n");
}

export function videoDescription(lesson: LessonForDescription & { grade?: number | null }) {
  const title = clean(lesson.title).toLowerCase();
  const headings = lesson.headings.map(clean).filter(h => h && h.toLowerCase() !== title);
  const takeaways = lesson.takeaways.map(clean).filter(Boolean);
  const parts = [
    `${clean(lesson.title)}${lesson.subject ? ` — урок з предмета «${prettySubject(lesson.subject)}»` : ""}${lesson.grade ? `, ${lesson.grade} клас` : ""}.`,
    takeaways.length ? `Головне з уроку:\n${takeaways.slice(0, 8).map(t => `• ${t}`).join("\n")}` : "",
    headings.length ? `Про що урок:\n${headings.map((h, i) => `${i + 1}. ${h}`).join("\n")}` : "",
    AUTO_FOOTER,
  ].filter(Boolean);
  return utf8Cut(parts.join("\n\n"), DESCRIPTION_LIMIT);
}

export function videoTags(title: string, subject: string | null, grade?: number | null, extra: string[] = []) {
  const tags = [subject ? prettySubject(subject) : "", grade ? `${grade} клас` : "", ...searchPhrases(subject, grade), videoTitle(title.replace(/\s+\|\s+[^|]*$/u, "")), "урок", "українською", ...extra.map(clean)].filter(Boolean);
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

/** D-164: YouTube shows chapters when the description lists at least three times from 00:00, each part 10 s or longer. */
export const CHAPTERS_HEADING = "Розділи уроку:";
const MIN_CHAPTER_SECONDS = 10;

function clock(seconds: number, long: boolean) {
  const s = Math.floor(seconds), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(2, "0"), ss = String(r).padStart(2, "0");
  return long ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * The chapters of a lesson video from its slides: each slide's heading and its length in the
 * video (narration plus the pause after it). The title slide is "Вступ"; a slide without a heading,
 * a repeated heading or a part shorter than 10 s joins the chapter before it. Empty when fewer than
 * three chapters remain (YouTube would ignore them).
 */
export function videoChapters(_lessonTitle: string, slides: { heading: string; seconds: number }[]) {
  const total = slides.reduce((sum, s) => sum + s.seconds, 0);
  const marks: { at: number; label: string }[] = [];
  let at = 0;
  slides.forEach((slide, index) => {
    // The title slide is always "Вступ" (its heading may carry a school label like "Урок 1."); other
    // headings lose lesson and paragraph numbers too (Alex 2026-12-04/05).
    const heading = slide.heading.trim() ? videoTitle(slide.heading).slice(0, 80) : "";
    const label = index === 0 ? "Вступ" : heading === "Урок" ? "" : heading;
    const last = marks[marks.length - 1];
    if (label && (!last || titleKey(label) !== titleKey(last.label))) marks.push({ at, label });
    at += slide.seconds;
  });
  // A part shorter than 10 s joins the one before it (the first part takes in the next one instead).
  for (;;) {
    const short = marks.findIndex((m, i) => (marks[i + 1]?.at ?? total) - m.at < MIN_CHAPTER_SECONDS);
    if (short < 0 || marks.length < 2) break;
    marks.splice(Math.max(short, 1), 1);
  }
  if (marks.length < 3 || marks[0]!.at !== 0) return "";
  const long = total >= 3600;
  return `${CHAPTERS_HEADING}\n${marks.map(m => `${clock(m.at, long)} ${m.label}`).join("\n")}`;
}

/** True when the description already lists chapters (written by this app or by hand). */
export function hasChapters(description: string | undefined) {
  return !!description && (description.includes(CHAPTERS_HEADING) || /^0?0:00\s/mu.test(description));
}

/**
 * The description with the chapters before the family story (or at the end), within YouTube's limit.
 * `tail` is where the part that is never shortened starts (an adult module: the channel footer).
 */
export function withChapters(description: string, chapters: string, tail = FAMILY_STORY) {
  if (!chapters) return description;
  const text = description.replace(new RegExp(`\\n*${CHAPTERS_HEADING}\\n(?:\\d{1,2}:\\d{2}(?::\\d{2})? [^\\n]*\\n?)+`, "u"), "\n\n").replace(/\n{3,}/g, "\n\n").trim();
  const cut = text.indexOf(tail);
  const before = (cut >= 0 ? text.slice(0, cut) : text).trim();
  const after = cut >= 0 ? text.slice(cut).trim() : "";
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  const room = DESCRIPTION_LIMIT - bytes(chapters) - bytes(after) - 8;
  const head = room > 0 ? utf8Cut(before, room) : "";
  return [head, chapters, after].filter(Boolean).join("\n\n");
}
