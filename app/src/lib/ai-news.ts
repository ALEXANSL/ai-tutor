/**
 * D-237 (Alex 2026-12-19: «модуль ютюб новин … жорстка рецензія та перевірка фактів, ніяких вигадок,
 * тільки перевірені джерела та посилання»; «просто розповідати цікавою мовою … знайти топчик і зробити
 * свою стрічку тижневих зведень»): a weekly AI news review on @AI-TUTOR-EDU, its own playlist.
 *
 * The pure part: the week, the schemas the AI answers in, the deterministic checks that a verifier's
 * quote really is on the source page, the selection of verified items and the public YouTube texts
 * (whose source links are the only outside links the public-text gate lets through).
 */
import { z } from "zod";
import { publicTextProblem } from "./youtube-public-text";
import { ADULT_CHANNEL_URL } from "./adult-channel";
import { FEEDBACK_EMAIL } from "./youtube-metadata";

export const NEWS_MIN_ITEMS = 3;
export const NEWS_MAX_ITEMS = 8;
/** Candidates the search may bring; each is checked on its own source page. */
export const NEWS_MAX_CANDIDATES = 14;
export const NEWS_PLAYLIST_TITLE = "Новини ШІ щотижня";
/** The key of the news «course» in the adult channel's upload line (settings.courses). */
export const NEWS_COURSE_KEY = "ai-news";
/** Rough cost of one issue: search + per-item check + final check + the narrated deck (~8 min). */
export const NEWS_ISSUE_ESTIMATE_USD = 4;

export const NEWS_CATEGORIES = ["release", "feature", "plugin", "research", "science", "business", "policy", "safety"] as const;
export const newsCategoryLabels: Record<(typeof NEWS_CATEGORIES)[number], string> = {
  release: "нова модель чи версія", feature: "нова функція", plugin: "плагін чи інтеграція", research: "дослідження",
  science: "наукове досягнення", business: "компанії й ринок", policy: "закони й правила", safety: "безпека",
};

const text = (max: number) => z.string().trim().max(max);

export const newsCandidateSchema = z.object({
  headline: text(160),
  what: text(900),
  why: text(500),
  category: z.enum(NEWS_CATEGORIES),
  company: text(80),
  /** YYYY-MM-DD, the publication date on the source page (checked in code, not by the schema). */
  date: text(10),
  sourceUrl: text(500),
  sourceName: text(120),
  sourceKind: z.enum(["official", "paper", "regulator", "press"]),
}).strict();
export type NewsCandidate = z.infer<typeof newsCandidateSchema>;
export const newsGatherSchema = z.object({ items: z.array(newsCandidateSchema).max(20), notes: text(1500) }).strict();

export const newsVerifySchema = z.object({
  verdict: z.enum(["confirmed", "partly", "not_confirmed"]),
  /** The headline rewritten from what the page confirms (the finder's headline is never published as is). */
  headline: text(160),
  publishedDate: z.string().trim().max(10),
  quotes: z.array(text(400)).max(4),
  facts: text(1200),
  problems: text(800),
}).strict();
export type NewsVerdict = z.infer<typeof newsVerifySchema>;

export const newsFinalSchema = z.object({
  verdict: z.enum(["pass", "fail"]),
  problems: z.array(z.object({ slide: z.number().int().min(0).max(200), claim: text(400), why: text(500) }).strict()).max(12),
  report: text(1500),
}).strict();
export type NewsFinal = z.infer<typeof newsFinalSchema>;

export interface NewsWeek { start: string; end: string; label: string }

const MONTHS = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
/** The calendar date (YYYY-MM-DD) in the family's time zone (data, not code: NFR-PLAT-7). */
export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

export function weekLabel(start: string, end: string) {
  const [ys, ms, ds] = start.split("-").map(Number) as [number, number, number];
  const [ye, me, de] = end.split("-").map(Number) as [number, number, number];
  if (ys !== ye) return `${ds} ${MONTHS[ms - 1]} ${ys} – ${de} ${MONTHS[me - 1]} ${ye}`;
  if (ms !== me) return `${ds} ${MONTHS[ms - 1]} – ${de} ${MONTHS[me - 1]} ${ye}`;
  return `${ds}–${de} ${MONTHS[me - 1]} ${ye}`;
}

/** The last full Monday–Sunday week before `now` (the family's calendar). */
export function lastFullWeek(now: Date, timeZone: string): NewsWeek {
  const today = localDate(now, timeZone);
  const back = ((weekday(today) + 6) % 7) + 1; // Monday → 1 … Sunday → 7: days back to the last Sunday
  const end = addDays(today, -back);
  const start = addDays(end, -6);
  return { start, end, label: weekLabel(start, end) };
}

/** «Зробити випуск зараз»: the seven days up to and including today. */
export function lastSevenDays(now: Date, timeZone: string): NewsWeek {
  const end = localDate(now, timeZone);
  const start = addDays(end, -6);
  return { start, end, label: weekLabel(start, end) };
}

/** The weekly issue starts on Monday or Tuesday (family time) from 09:00 when none was made since that Monday. */
export function weeklyIssueDue(now: Date, lastCreatedAt: string | null, timeZone: string): boolean {
  const today = localDate(now, timeZone);
  const day = weekday(today);
  if (day !== 1 && day !== 2) return false;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (day === 1 && hour < 9) return false;
  const monday = day === 1 ? today : addDays(today, -1);
  return !lastCreatedAt || localDate(new Date(lastCreatedAt), timeZone) < monday;
}

export const issueTitle = (week: NewsWeek) => `Новини ШІ за тиждень: ${week.label}`;

/** Comparable form of a URL (no fragment, no tracking tail, no trailing slash, lower case host). */
export function normalizeUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    // Ignore only known tracking keys; article IDs and every other query argument stay significant.
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key) || /^(trk|gclid|fbclid|ref_src)$/i.test(key)) url.searchParams.delete(key);
    }
    return `${url.protocol}//${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch { return null; }
}

/** Only https pages on public host names (never an IP, localhost or an internal name). */
export function safeSourceUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    if (!host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || /^[\d.]+$/.test(host) || host.includes(":") || host === "localhost") return null;
    if (/(^|\.)(youtube\.com|youtu\.be|t\.me|facebook\.com|instagram\.com|tiktok\.com)$/.test(host)) return null;
    url.hash = "";
    return url.toString();
  } catch { return null; }
}

/** Use the same safe URL identity for both discovery and independent verification. */
function sourceEvidenceKey(raw: string): string | null {
  const safe = safeSourceUrl(raw);
  return safe ? normalizeUrl(safe) : null;
}

/** The search's own pages: a candidate whose source the search never returned is not a found fact. */
export function keepFoundCandidates(items: NewsCandidate[], found: { url: string }[] | undefined): NewsCandidate[] {
  const known = new Set((found ?? []).map(f => sourceEvidenceKey(f.url)).filter(Boolean));
  const seen = new Set<string>();
  const out: NewsCandidate[] = [];
  for (const item of items) {
    const safe = safeSourceUrl(item.sourceUrl);
    const key = safe ? normalizeUrl(safe) : null;
    if (!safe || !key || !known.has(key) || seen.has(key)) continue;
    if (item.headline.length < 5 || item.what.length < 20 || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    const headline = item.headline.toLowerCase().replace(/\s+/g, " ");
    if (out.some(o => o.headline.toLowerCase().replace(/\s+/g, " ") === headline)) continue;
    seen.add(key);
    out.push({ ...item, sourceUrl: safe });
  }
  return out.slice(0, NEWS_MAX_CANDIDATES);
}

/** Visible text of an HTML page (scripts, styles and tags removed, entities decoded, spaces collapsed). */
export function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h\d|tr|br|section|article)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/[ \t\f\v\r]+/g, " ").replace(/\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();
}

const comparable = (value: string) => value.toLowerCase()
  .replace(/[‘’ʼ`´]/g, "'").replace(/[“”«»„]/g, "\"").replace(/[‐‑‒–—―]/g, "-").replace(/\s+/g, " ").trim();

/** True when the quote (at least 20 characters) is on the page word for word (quotes, dashes and spaces aside). */
export function quoteOnPage(quote: string, page: string): boolean {
  const q = comparable(quote).replace(/^["'.…\s]+|["'.…\s]+$/g, "");
  return q.length >= 20 && comparable(page).includes(q);
}

export interface VerifiedNews extends NewsCandidate {
  /** What the source page supports, in the checker's words (the deck tells only this). */
  facts: string;
  quotes: string[];
  publishedDate: string;
  method: "page" | "web";
}
export interface DroppedNews { headline: string; sourceUrl: string; reason: string }

/** A checked candidate goes into the issue only when its source confirms it and it is from the week. */
export function acceptVerdict(item: NewsCandidate, verdict: NewsVerdict, week: NewsWeek, page: string | null): { ok: VerifiedNews } | { dropped: DroppedNews } {
  const drop = (reason: string) => ({ dropped: { headline: item.headline, sourceUrl: item.sourceUrl, reason } });
  if (verdict.verdict === "not_confirmed") return drop(`джерело не підтверджує: ${verdict.problems || "без пояснення"}`.slice(0, 400));
  // Codex review #391: a partly confirmed item is dropped whole (Alex: «ніяких вигадок»), never repaired.
  if (verdict.verdict === "partly") return drop(`джерело підтверджує лише частину: ${verdict.problems || "без пояснення"}`.slice(0, 400));
  const quotes = page ? verdict.quotes.filter(q => quoteOnPage(q, page)) : verdict.quotes.filter(q => q.trim().length >= 20);
  if (!quotes.length) return drop(page ? "перевіряльник не навів жодної дослівної цитати зі сторінки джерела" : "немає цитати з джерела");
  if (verdict.facts.trim().length < 20) return drop("перевіряльник не виписав підтверджені факти");
  if (verdict.headline.trim().length < 5) return drop("перевіряльник не склав заголовок із підтвердженого");
  // The date must come from the checker (the page), never from the finder.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(verdict.publishedDate)) return drop("на сторінці джерела не знайдено дати публікації");
  const date = verdict.publishedDate;
  if (date < addDays(week.start, -1) || date > addDays(week.end, 1)) return drop(`дата ${date} поза тижнем ${week.label}`);
  // Only checked text goes on: the checker's headline and facts; the finder's «why» is not a checked fact.
  return { ok: { ...item, headline: verdict.headline.trim(), what: verdict.facts.trim(), why: "", facts: verdict.facts.trim(), quotes: quotes.slice(0, 3), publishedDate: date, method: page ? "page" : "web" } };
}

/** When the server cannot read the article, require evidence for that article, not just its domain.
 * The verifier's citations still cannot prove a verbatim quote without the actual page text.
 */
export function acceptWebVerdict(item: NewsCandidate, verdict: NewsVerdict, week: NewsWeek, sources: { url: string }[] | undefined): ReturnType<typeof acceptVerdict> {
  const key = sourceEvidenceKey(item.sourceUrl);
  if (!key || !(sources ?? []).some(s => sourceEvidenceKey(s.url) === key)) {
    return { dropped: { headline: item.headline, sourceUrl: item.sourceUrl, reason: "сторінку джерела не вдалося відкрити для перевірки" } };
  }
  return acceptVerdict(item, verdict, week, null);
}

/** The checked material the deck team may tell (and nothing beyond it). */
export function newsFactSheet(title: string, week: NewsWeek, items: VerifiedNews[]): string {
  return [
    `Випуск «${title}». Період: ${week.label}.`,
    "Це ЄДИНЕ джерело фактів для випуску. Кожну новину перевірено на сторінці першоджерела; розповідай лише те, що тут написано, своїми словами. Нічого не додавай від себе: жодних чисел, дат, назв, цитат чи обіцянок, яких немає нижче.",
    ...items.map((item, index) => [
      `Новина ${index + 1}. ${item.headline}`,
      `Хто: ${item.company || item.sourceName}. Дата: ${item.publishedDate}. Тип: ${newsCategoryLabels[item.category]}.`,
      `Підтверджені факти: ${item.facts}`,
      `Дослівно з джерела: ${item.quotes.map(q => `«${q}»`).join(" ")}`,
      `Джерело (назви його голосом): ${item.sourceName}, ${item.sourceUrl}`,
    ].filter(Boolean).join("\n")),
  ].join("\n\n");
}

const firstSentence = (value: string, max = 220) => {
  const clean = value.replace(/\s+/g, " ").trim();
  const cut = clean.match(/^.{20,}?[.!?](\s|$)/u)?.[0]?.trim() ?? clean;
  return cut.length > max ? `${cut.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : cut;
};
const fits = (value: string, kind: "title" | "description" = "description") => !publicTextProblem(value, kind);

/** The source links of the description: the only outside links a news video may carry. */
export const newsLinks = (items: Pick<VerifiedNews, "sourceUrl">[]) => items.map(i => i.sourceUrl);

/** The video's public description: the items with their primary sources, the honest note, contacts. */
export function newsDescription(week: NewsWeek, items: VerifiedNews[]): string {
  // YouTube counts the limit in bytes and chapters are added after. Codex review #391: every item keeps
  // its headline and source link; the one-line summaries are added only while there is room.
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  const BUDGET = 3400;
  const blocks = items.map((item, index) => {
    const head = `${index + 1}. ${item.headline.replace(/\s+/g, " ").trim()}`;
    const line = firstSentence(item.facts);
    return { head: fits(head) ? head : `${index + 1}. Новина від ${item.sourceName}`, line: fits(line) ? line : "", source: `Джерело: ${item.sourceName} — ${item.sourceUrl}` };
  });
  const render = (withLine: boolean[]) => blocks.map((b, i) => [b.head, withLine[i] ? b.line : "", b.source].filter(Boolean).join("\n")).join("\n\n");
  const withLine = blocks.map(() => false);
  for (let i = 0; i < blocks.length; i++) {
    if (!blocks[i]!.line) continue;
    withLine[i] = true;
    if (bytes(render(withLine)) > BUDGET) withLine[i] = false;
  }
  return [
    `Головне зі світу штучного інтелекту за ${week.label}: коротко, простою мовою й лише з перевірених джерел.`,
    render(withLine),
    "Кожну новину ми перевірили за першоджерелом (офіційний блог компанії, наукову статтю чи документ регулятора); посилання — біля кожної новини. Помітили неточність? Напишіть у коментарях або на " + FEEDBACK_EMAIL + ".",
    `Нові огляди щотижня на каналі AI-TUTOR EDU: ${ADULT_CHANNEL_URL}`,
  ].filter(Boolean).join("\n\n");
}

export function newsTags(items: Pick<VerifiedNews, "company">[]): string[] {
  const tags = ["новини ШІ", "новини штучного інтелекту", "штучний інтелект", "огляд тижня", "AI news", "ШІ українською"];
  for (const item of items) {
    const company = item.company.replace(/[<>,]/g, " ").replace(/\s+/g, " ").trim();
    if (company && company.length <= 30 && !tags.some(t => t.toLowerCase() === company.toLowerCase())) tags.push(company);
  }
  const out: string[] = [];
  for (const tag of tags) if (!publicTextProblem(tag, "tag") && [...out, tag].join(",").length <= 450) out.push(tag);
  return out;
}

export const NEWS_PLAYLIST_ABOUT = [
  "Щотижневий огляд головних новин штучного інтелекту українською: нові моделі й версії, нові функції та плагіни, наукові досягнення й важливі рішення.",
  "Кожну новину перевіряємо за першоджерелом: офіційні блоги компаній, наукові статті, документи регуляторів. Посилання — в описі кожного відео.",
  `Канал AI-TUTOR EDU: ${ADULT_CHANNEL_URL}`,
].join("\n\n");

/** How the issue stands, for the parent's panel. */
export type NewsIssueState = "gathering" | "verifying" | "writing" | "deck" | "checking" | "queued" | "rendering" | "review" | "uploading" | "published" | "held" | "failed";
export const newsStateLabels: Record<NewsIssueState, string> = {
  gathering: "шукаю новини тижня", verifying: "перевіряю кожну новину за джерелом", writing: "пишеться сценарій і перевіряються факти",
  deck: "готується озвучена презентація", checking: "фінальна перевірка фактів у готовому відео", queued: "в черзі на канал",
  rendering: "збирається відео з дикторкою", review: "відео готове — чекає твого «Опублікувати»", uploading: "викладається на канал",
  published: "на каналі", held: "зупинено перевіркою — не викладено", failed: "не вдалося",
};
