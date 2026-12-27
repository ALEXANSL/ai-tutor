/**
 * D-211 (Alex 2026-12-17 «зроби шортси, але з попереднім переглядом»): a vertical YouTube Short
 * cut from a finished narrated lesson. One to three consecutive slides with their own pictures and
 * the lesson's own recorded voice (no new voice, no generated video), a short hook on top and a
 * "full lesson on the channel" card at the end. The parent watches it in the app first and only
 * then presses «Опублікувати на YouTube». Pure functions (no I/O).
 */
import { publicTextProblem } from "./youtube-public-text";
import { subscribeUrl } from "./subscribe-call";
import { FAMILY_STORY, FEEDBACK_LINE, SUBSCRIBE_LINE, prettySubject, videoTitle } from "./youtube-metadata";

export const SHORT_W = 1080;
export const SHORT_H = 1920;
export const SHORT_FPS = 15;
/** Seconds of the closing card (picture only, no voice). */
export const SHORT_END_SECONDS = 2.5;
/** What the Short aims at, in seconds of voice (the end card is added). */
export const SHORT_MIN_SECONDS = 15;
export const SHORT_TARGET_SECONDS = 45;
export const SHORT_MAX_SECONDS = 70;
/** YouTube counts a vertical video as a Short up to three minutes. */
export const SHORT_HARD_LIMIT_SECONDS = 175;
/** Roughly how many characters of Ukrainian narration the voice reads in a second. */
export const CHARS_PER_SECOND = 14;
export const SHORT_MAX_SLIDES = 3;

export interface DeckShortYouTube { state: "pending" | "ready" | "error"; videoId?: string; error?: string; failures?: number; at?: string }
export interface DeckShort {
  /** planning: the AI picks the moment; rendering: the MP4 is being made; ready: made (uploaded at once when `auto`);
   * skipped: D-214, the team found no moment worth a Short (or the week's Shorts are already out). */
  state: "planning" | "rendering" | "ready" | "error" | "skipped";
  /** D-214 (Alex 2026-12-17 «який сенс в ручному управлінні?»): made with the lesson and uploaded by itself. */
  auto?: boolean;
  /** D-214: one of the first Shorts picked from lessons already on the channel (not counted in the week's limit). */
  backfill?: boolean;
  /** Why the team made no Short (state "skipped"). */
  reason?: string;
  /** Indexes of the lesson's slides (consecutive). */
  slides: number[];
  /** The words on top of the video (and the base of its title). */
  hook: string;
  title: string;
  /** Moments already tried (slide index lists), so «Інший фрагмент» picks something new. */
  tried?: number[][];
  error?: string;
  /** When this version was asked for / finished. */
  at: string;
  bytes?: number;
  seconds?: number;
  youtube?: DeckShortYouTube | null;
}

export interface ShortCandidate { index: number; heading: string; narration: string; seconds: number }

const say = (text: string) => text.replace(/[<>*_#`]/g, "").replace(/\s+/g, " ").trim();

/** Slides a Short may use: not the title slide, not the closing summary, with voice and length that fit. */
export function shortCandidates(slides: { narration: string; heading?: string; cover?: boolean }[]): ShortCandidate[] {
  const last = slides.length - 1;
  return slides.flatMap((s, index) => {
    const narration = say(s.narration);
    if (!narration || s.cover || (index === 0 && slides.length > 3) || (index === last && slides.length > 3)) return [];
    const seconds = Math.round(narration.length / CHARS_PER_SECOND);
    return seconds > SHORT_MAX_SECONDS ? [] : [{ index, heading: say(s.heading ?? ""), narration, seconds }];
  });
}

const key = (slides: number[]) => slides.join(",");

/** The AI's pick checked: 1–3 consecutive candidates, total voice within the limits, not tried before. */
export function validPick(pick: number[], candidates: ShortCandidate[], tried: number[][] = []): number[] | null {
  const slides = [...new Set(pick)].sort((a, b) => a - b);
  if (!slides.length || slides.length > SHORT_MAX_SLIDES) return null;
  if (slides.some((n, i) => i > 0 && n !== slides[i - 1]! + 1)) return null;
  const chosen = slides.map(n => candidates.find(c => c.index === n));
  if (chosen.some(c => !c)) return null;
  const seconds = chosen.reduce((sum, c) => sum + c!.seconds, 0);
  if (seconds < SHORT_MIN_SECONDS || seconds > SHORT_MAX_SECONDS) return null;
  if (tried.some(t => key(t) === key(slides))) return null;
  return slides;
}

/** When the AI fails: the run of consecutive slides nearest to the target length, from the middle of the lesson, not tried before. */
export function fallbackPick(candidates: ShortCandidate[], tried: number[][] = []): number[] | null {
  let best: { slides: number[]; score: number } | null = null;
  const middle = candidates.length ? candidates[Math.floor(candidates.length / 2)]!.index : 0;
  for (let i = 0; i < candidates.length; i++) {
    for (let n = 1; n <= SHORT_MAX_SLIDES && i + n <= candidates.length; n++) {
      const slides = candidates.slice(i, i + n).map(c => c.index);
      if (!validPick(slides, candidates, tried)) continue;
      const seconds = candidates.slice(i, i + n).reduce((s, c) => s + c.seconds, 0);
      const score = Math.abs(seconds - SHORT_TARGET_SECONDS) + Math.abs(slides[0]! - middle) * 2;
      if (!best || score < best.score) best = { slides, score };
    }
  }
  return best?.slides ?? null;
}

/** The hook on screen: one short line, no school labels, no markup. */
export function cleanHook(hook: string, fallback: string) {
  const h = videoTitle(say(hook).replace(/["«»]/g, "")).replace(/[.!]+$/u, "");
  return h && h.length >= 6 && h.length <= 70 && !publicTextProblem(h, "title") ? h : videoTitle(fallback).slice(0, 70);
}

/** The Short's YouTube title: the hook, then «#shorts» so search and the feed recognise it. */
export function shortTitle(hook: string) {
  const base = videoTitle(hook).replace(/#\S+/g, "").trim().slice(0, 88).trimEnd();
  return `${base} #shorts`;
}

/** Description: what the Short is about, a link to the full lesson, the family story and the usual footer. */
export function shortDescription(input: { hook: string; lessonTitle: string; subject: string | null; grade: number | null; lessonVideoId?: string | null; channelUrl?: string | null }) {
  const subject = input.subject ? `${prettySubject(input.subject)}${input.grade ? `, ${input.grade} клас` : ""}` : "";
  // The internal lesson title can hold school labels («Діагностична робота №4») that the public-text gate refuses: then leave the name out.
  const name = publicLessonName(input.lessonTitle);
  const named = name ? `Повний урок «${name}»` : "Повний урок";
  const full = input.lessonVideoId ? `${named}: https://youtu.be/${input.lessonVideoId}`
    : input.channelUrl ? `${named} — на каналі: ${input.channelUrl}` : `${named} — на нашому каналі.`;
  return [
    `${videoTitle(say(input.hook))}.${subject ? ` ${subject}.` : ""}`,
    full,
    FAMILY_STORY,
    `${SUBSCRIBE_LINE}\n${FEEDBACK_LINE}`,
    "#shorts",
  ].join("\n\n").slice(0, 4800);
}

/**
 * D-239: the description of a Short cut from an adult course module (@AI-TUTOR-EDU): no children's
 * family story, a link to the full module and to the course channel.
 */
export function adultShortDescription(input: { hook: string; module: string; course: string; moduleVideoId?: string | null; channelUrl: string; feedback: string; en?: boolean }) {
  const name = publicLessonName(input.module);
  const course = publicLessonName(input.course);
  const en = !!input.en;
  const full = input.moduleVideoId
    ? `${en ? "Full module" : "Повний модуль"}${name ? ` «${name}»` : ""}: https://youtu.be/${input.moduleVideoId}`
    : `${en ? "Full module" : "Повний модуль"}${name ? ` «${name}»` : ""} ${en ? "on the channel" : "— на каналі"}: ${input.channelUrl}`;
  return [
    `${videoTitle(say(input.hook))}.`,
    full,
    `${en ? "The whole course in order" : "Увесь курс по порядку"}${course ? ` «${course}»` : ""}: ${input.channelUrl}`,
    `${en ? "Subscribe to the channel" : "Підписатися на канал"}: ${subscribeUrl("AI-TUTOR-EDU")}`,
    en ? `Questions and course ideas: ${input.feedback}` : `Питання й ідеї курсів: ${input.feedback}`,
    "#shorts",
  ].join("\n\n").slice(0, 4800);
}

/**
 * D-261: the words that send a Short's viewer to its full module. Links in a Short's description are not
 * clickable on YouTube, so the picture itself names the module to look for on the channel.
 */
export function moduleCall(title: string, en = false) {
  const [, n, rest = ""] = title.match(/^\s*(?:Модуль|Module)\s+(\d+)\.\s*(.*)$/iu) ?? [];
  const topic = publicLessonName(rest.split(/:\s/u)[0]!.trim());
  if (!n) return en ? { line: "Full module on the channel", end: "Full module on the channel" } : { line: "Повний модуль — на каналі", end: "Повний модуль — на каналі" };
  return en ? { line: `Full Module ${n} on the channel`, end: `Full Module ${n}${topic ? ` “${topic}”` : ""} on the channel` }
    : { line: `Повний модуль ${n} — на каналі`, end: `Повний модуль ${n}${topic ? ` «${topic}»` : ""} — на каналі` };
}

/**
 * D-261 (Alex 2026-12-27 «ТАК, працюй»): course Shorts go up evenly, one a day in the family's evening,
 * not all in one day. 20 hours between two, so the daily moment does not drift later and later.
 */
export const ADULT_SHORT_GAP_MS = 20 * 3600_000;
export const ADULT_SHORT_HOURS = { from: 17, to: 22 } as const;

/** Milliseconds until the next course Short may go up; 0 = now. */
export function adultShortWaitMs(last: readonly string[] | undefined, now = Date.now()) {
  const newest = Math.max(0, ...(last ?? []).map(t => Date.parse(t)).filter(t => Number.isFinite(t) && t <= now));
  return Math.max(0, newest + ADULT_SHORT_GAP_MS - now);
}

/** Is it the hour (family's time zone) when a waiting course Short is sent up? */
export function adultShortHour(timeZone: string, now = Date.now()) {
  const hour = Number(new Date(now).toLocaleString("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }));
  return hour >= ADULT_SHORT_HOURS.from && hour < ADULT_SHORT_HOURS.to;
}

/** Milliseconds until a course Short may really go up: after the pause and inside the evening hours; 0 = now. */
export function adultShortDelayMs(last: readonly string[] | undefined, timeZone: string, now = Date.now()) {
  const pause = adultShortWaitMs(last, now), step = 10 * 60_000;
  for (let wait = pause; wait <= pause + 24 * 3600_000; wait += step) if (adultShortHour(timeZone, now + wait)) return wait;
  return pause;
}

/** A finished Short that only YouTube's upload limit kept off the channel: nothing is wrong with it. */
export function shortHitLimit(short: Pick<DeckShort, "state" | "youtube"> | null | undefined) {
  return short?.state === "ready" && short.youtube?.state === "error" && /uploadLimit|quota|rateLimit/i.test(short.youtube.error ?? "");
}

export interface WaitingShort { id: string; title: string; language: string | null; short: DeckShort | null }
/** The next Short to send up: Ukrainian before English, then in the course's order; null while one is on its way. */
export function nextAdultShort(rows: readonly WaitingShort[]): WaitingShort | null {
  if (rows.some(r => shortBusy(r.short))) return null;
  const n = (r: WaitingShort) => Number(r.title.match(/^\s*\S+\s+(\d+)\./u)?.[1] ?? 999);
  return rows.filter(r => shortHitLimit(r.short)).sort((a, b) => Number(!!a.language) - Number(!!b.language) || n(a) - n(b))[0] ?? null;
}

/** The lesson's title as viewers may see it, or "" when it holds something the public-text gate refuses. */
export function publicLessonName(title: string) {
  const name = videoTitle(title);
  return name && !publicTextProblem(name, "title") && !publicTextProblem(`«${name}»`, "description") ? name : "";
}

/** True while the app is working on the Short (nothing for the parent to press). */
export function shortBusy(short: DeckShort | null | undefined) {
  return short?.state === "planning" || short?.state === "rendering" || short?.youtube?.state === "pending";
}

/** D-214: at most this many automatic Shorts a week (YouTube punishes mass-produced repetitive uploads). */
export const SHORT_WEEKLY_CAP = 4;
const WEEK_MS = 7 * 24 * 3600_000;
/** Upload times kept for the weekly limit (last 50). */
export function withShortUpload(list: string[] | undefined, now = Date.now()) {
  return [...(list ?? []), new Date(now).toISOString()].slice(-50);
}
export function shortsThisWeek(list: string[] | undefined, now = Date.now()) {
  return (list ?? []).filter(at => now - Date.parse(at) < WEEK_MS).length;
}

/**
 * D-214: lessons already on the channel that get the first Shorts: the reviewer's best-rated
 * ones, at most two per subject, newest first among equals.
 */
export function backfillLessons<T extends { id: string; subjectId: string; score: number; at: string }>(lessons: T[], count: number): T[] {
  const sorted = [...lessons].sort((a, b) => b.score - a.score || b.at.localeCompare(a.at));
  const per = new Map<string, number>();
  const out: T[] = [];
  for (const l of sorted) {
    if (out.length >= count) break;
    if ((per.get(l.subjectId) ?? 0) >= 2) continue;
    per.set(l.subjectId, (per.get(l.subjectId) ?? 0) + 1);
    out.push(l);
  }
  return out;
}

/** A Short stuck in work for this long gets a «Спробувати ще раз» button. */
export const SHORT_STALE_MS = 15 * 60_000;

/** Work on the Short has gone on too long (a lost queue step): the parent may start it again. */
export function shortStale(short: DeckShort | null | undefined, now = Date.now()) {
  return shortBusy(short) && short?.youtube?.state !== "pending" && now - Date.parse(short?.at ?? "") > SHORT_STALE_MS;
}

/** D-241 (Alex 2026-12-19 «в додатку я не бачу шортсів»): one row of the Shorts list in «Майстерня YouTube». */
export interface ShortListRow { id: string; lesson: string; adult: boolean; short: Pick<DeckShort, "state" | "title" | "at" | "error" | "reason" | "youtube"> }
export interface ShortListItem { id: string; lesson: string; channel: "AI-TUTOR-UA" | "AI-TUTOR-EDU"; title: string; status: string; videoId?: string; at: string }
export interface ShortList { onChannel: ShortListItem[]; coming: ShortListItem[]; problems: ShortListItem[]; skipped: number }

/** Sorts the lessons' Shorts into what is on the channel, what is still coming (and when) and what failed. */
export function shortList(rows: readonly ShortListRow[]): ShortList {
  const out: ShortList = { onChannel: [], coming: [], problems: [], skipped: 0 };
  for (const row of rows) {
    const s = row.short;
    const item = { id: row.id, lesson: row.lesson, channel: row.adult ? "AI-TUTOR-EDU" as const : "AI-TUTOR-UA" as const, title: (s.title || "").replace(/\s*#shorts\s*$/u, ""), at: s.at ?? "" };
    const yt = s.youtube;
    if (s.state === "skipped") out.skipped += 1;
    else if (s.state === "ready" && yt?.state === "ready" && yt.videoId) out.onChannel.push({ ...item, status: "На YouTube", videoId: yt.videoId });
    else if (s.state === "error" || (s.state === "ready" && yt?.state === "error")) out.problems.push({ ...item, status: (s.state === "error" ? s.error : yt?.error) || "Шортс не вдалося зробити." });
    else out.coming.push({ ...item, status: s.state === "planning" ? "Команда вибирає момент уроку (у черзі підготовки)" : s.state === "rendering" ? "Збирається вертикальне відео"
      : yt?.state === "pending" ? yt.error || "Викладається на YouTube" : "Готовий, чекає викладання" });
  }
  const newest = (a: ShortListItem, b: ShortListItem) => b.at.localeCompare(a.at);
  out.onChannel.sort(newest); out.coming.sort(newest); out.problems.sort(newest);
  return out;
}
