/**
 * D-250 (Alex 2026-12-21, after the first issue came out as a course-style deck: «НЕХАЙ РОЛИК МОЖЕ БУТИ
 * МЕНШИМ, але можна ж згенерувати відео де приємного вигляду живий диктор розповідає на відповідному
 * фоні … це ж як шортс, важлива привабливість ролика та динамічність»): the weekly AI news issue is a
 * 60–90 s vertical video. A presenter (an AI talking head made once, same face and voice every week)
 * opens and closes it; between them the week's news runs as fast, code-drawn motion cards voiced by the
 * same voice. The script and its shot list are written by the strongest model (Alex: «якщо будемо
 * халтурити з контентом, то канал швидко помре»), then checked against the verified facts.
 *
 * The pure part: the script schema, word timing from ElevenLabs character alignment, the timeline.
 */
import { z } from "zod";

export const REEL_W = 1080;
export const REEL_H = 1920;
export const REEL_FPS = 30;
/** The presenter's voice (ElevenLabs library voice «Mila G», the voice of the presenter clips). */
export const REEL_VOICE_ID = "zDLnIEu0UzYpFE8fq9aq";
export const REEL_TTS_MODEL = "eleven_v4";
/** Seconds of air after each voiced card, so cuts breathe. */
export const REEL_GAP = 0.25;
export const REEL_MAX_SECONDS = 100;

export const REEL_LAYOUTS = ["headline", "bigNumber", "list", "quote", "compare"] as const;
export type ReelLayout = (typeof REEL_LAYOUTS)[number];
export const REEL_SFX = ["whoosh", "pop", "tick", "none"] as const;

const text = (max: number) => z.string().trim().max(max);

export const reelCardSchema = z.object({
  id: text(40),
  /** 0 = the week's hook before the presenter; 1..n = the news in the order they are told. */
  newsIndex: z.number().int().min(0).max(8),
  layout: z.enum(REEL_LAYOUTS),
  /** What the voice says over this card (Ukrainian, names written the way they are pronounced). */
  voice: text(420),
  kicker: text(40),
  title: text(110),
  /** For bigNumber: the figure exactly as in the source («18 000», «6,8 млн $»), otherwise empty. */
  number: text(24),
  /** For bigNumber: what the number counts; for quote: who says it. */
  label: text(90),
  /** For list / compare: 2–4 short lines (compare: «було → стало» pairs written «A → B»). */
  items: z.array(text(70)).max(4),
  sfx: z.enum(REEL_SFX),
}).strict();
export type ReelCard = z.infer<typeof reelCardSchema>;

export const reelScriptSchema = z.object({
  /** YouTube title, ≤ 70 characters, without hashtags. */
  title: text(90),
  /** order[i] is the input news number `n` told as newsIndex i + 1 (every input news exactly once). */
  order: z.array(z.number().int().min(1).max(8)).min(1).max(8),
  /** One line per news in telling order, for the YouTube description (≤ 100 characters each). */
  headlines: z.array(text(140)).max(8),
  cards: z.array(reelCardSchema).min(4).max(24),
  /** For each card id: every claim the voice and the screen make and which verified fact it comes from. */
  factMap: z.array(z.object({ card: text(40), claims: z.array(text(300)).max(8) }).strict()).max(24),
}).strict();
export type ReelScript = z.infer<typeof reelScriptSchema>;

export const reelCheckSchema = z.object({
  verdict: z.enum(["pass", "fail"]),
  problems: z.array(z.object({ card: text(40), problem: text(400), fix: text(400) }).strict()).max(20),
  report: text(1500),
}).strict();
export type ReelCheck = z.infer<typeof reelCheckSchema>;

/** Problems the code itself finds in a script, before any AI check. */
export function scriptProblems(script: ReelScript, newsCount: number): string[] {
  const out: string[] = [];
  if (script.cards[0]?.newsIndex !== 0) out.push("Перша картка має бути хуком тижня (newsIndex 0).");
  const order = [...script.order].sort((x, y) => x - y);
  if (script.headlines.length !== newsCount) out.push(`Поле headlines має містити ${newsCount} рядки — по одному на новину в порядку розповіді.`);
  if (order.length !== newsCount || order.some((n, i) => n !== i + 1)) out.push(`Поле order має містити кожну новину 1..${newsCount} рівно один раз.`);
  const told = new Set(script.cards.map(c => c.newsIndex).filter(n => n > 0));
  for (let i = 1; i <= newsCount; i++) if (!told.has(i)) out.push(`Новина ${i} не має жодної картки.`);
  for (const n of told) if (n > newsCount) out.push(`Картка посилається на новину ${n}, а новин лише ${newsCount}.`);
  let last = 0;
  for (const c of script.cards) {
    if (c.newsIndex > 0 && c.newsIndex < last) out.push(`Новина ${c.newsIndex} повертається після новини ${last}: картки однієї новини мають іти підряд.`);
    if (c.newsIndex > 0) last = Math.max(last, c.newsIndex);
    if (!c.voice) out.push(`Картка ${c.id} без голосу.`);
    if (c.layout === "bigNumber" && !c.number) out.push(`Картка ${c.id}: bigNumber без числа.`);
    if ((c.layout === "list" || c.layout === "compare") && c.items.length < 2) out.push(`Картка ${c.id}: ${c.layout} потребує щонайменше двох рядків.`);
    if (/(?<!\p{L})ШІ(?!\p{L})/u.test(c.voice)) out.push(`Картка ${c.id}: у голосі «ШІ» — диктор має казати «штучний інтелект».`);
  }
  const words = script.cards.reduce((n, c) => n + c.voice.split(/\s+/u).filter(Boolean).length, 0);
  if (words > 190) out.push(`Голосу забагато (${words} слів): випуск має вкластися приблизно у 80 секунд.`);
  if (new Set(script.cards.map(c => c.id)).size !== script.cards.length) out.push("Ідентифікатори карток повторюються.");
  return out;
}

export interface WordTime { word: string; start: number; end: number }

/** Words with their times from ElevenLabs character alignment (`/with-timestamps`). */
export function wordsFromAlignment(a: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }): WordTime[] {
  const out: WordTime[] = [];
  let word = "", start = 0, end = 0;
  a.characters.forEach((ch, i) => {
    if (/\s/u.test(ch)) {
      if (word) out.push({ word, start, end });
      word = "";
      return;
    }
    if (!word) start = a.character_start_times_seconds[i] ?? end;
    word += ch;
    end = a.character_end_times_seconds[i] ?? end;
  });
  if (word) out.push({ word, start, end });
  // A lone dash or punctuation is not a caption word: glue it to the word before.
  const merged: WordTime[] = [];
  for (const w of out) {
    if (!/[\p{L}\p{N}]/u.test(w.word) && merged.length) { merged[merged.length - 1]!.word += ` ${w.word}`; merged[merged.length - 1]!.end = w.end; }
    else merged.push({ ...w });
  }
  return merged;
}

/** Caption chunks of up to `max` words, broken at sentence ends, shown from the first word's start. */
export function captionChunks(words: WordTime[], max = 3, maxChars = 20): WordTime[][] {
  const out: WordTime[][] = [];
  let cur: WordTime[] = [];
  const len = (ws: WordTime[]) => ws.reduce((n, w) => n + w.word.length + 1, -1);
  for (const w of words) {
    if (cur.length && len([...cur, w]) > maxChars) { out.push(cur); cur = []; }
    cur.push(w);
    if (cur.length >= max || /[.!?:;,—]$/u.test(w.word)) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

export interface TimedCard { card: ReelCard; start: number; duration: number; voiceSeconds: number; words: WordTime[] }

/** Where each card sits on the cards' own clock (the presenter clips are cut in between, not counted here). */
export function cardTimeline(cards: { card: ReelCard; voiceSeconds: number; words: WordTime[] }[], gap = REEL_GAP): TimedCard[] {
  let t = 0;
  return cards.map(c => {
    const duration = Math.max(1.6, c.voiceSeconds + gap);
    const timed = { ...c, start: t, duration };
    t += duration;
    return timed;
  });
}

/** Ease-out cubic, 0..1 → 0..1 (clamped). */
export function easeOut(x: number): number {
  const v = Math.min(1, Math.max(0, x));
  return 1 - (1 - v) ** 3;
}

/** A figure that counts up: «18 000» at progress 0.5 is «9 000»; non-numeric figures appear as they are. */
export function countUp(figure: string, progress: number): string {
  const m = figure.match(/^([^\p{L}\d]*?)(\d[\d\s ]*(?:[.,]\d+)?)(.*)$/u); // «GPT-6» is a name, not a figure
  if (!m) return figure;
  const [, pre, num, post] = m as unknown as [string, string, string, string];
  const decimals = (num.match(/[.,](\d+)$/u)?.[1] ?? "").length;
  const sep = num.includes(",") ? "," : ".";
  const value = Number(num.replace(/[\s ]/gu, "").replace(",", "."));
  if (!Number.isFinite(value)) return figure;
  const now = value * easeOut(progress);
  const fixed = now.toFixed(decimals);
  const [int, frac] = fixed.split(".");
  const grouped = /[\s ]/u.test(num) ? int!.replace(/\B(?=(\d{3})+(?!\d))/gu, " ") : int!;
  return `${pre}${grouped}${frac ? `${sep}${frac}` : ""}${post}`;
}

/** «help.openai.com · 14.12.2026» — the source line on every news card. */
export function sourceLine(url: string, date: string): string {
  let host = url;
  try { host = new URL(url).hostname.replace(/^www\./u, ""); } catch { /* keep as is */ }
  const [y, m, d] = date.split("-");
  return y && m && d ? `${host} · ${d}.${m}.${y}` : host;
}

export const REEL_LANGS = ["uk", "en"] as const;
export type ReelLang = (typeof REEL_LANGS)[number];
export const REEL_PLAYLIST: Record<ReelLang, { key: string; title: string }> = {
  uk: { key: "ai-news", title: "Новини ШІ щотижня" },
  en: { key: "ai-news-en", title: "AI News Weekly" },
};

/** «14–20 December 2026» for the English edition. */
export function weekLabelEn(start: string, end: string): string {
  const d = (iso: string) => new Date(`${iso}T12:00:00Z`);
  const a = d(start), b = d(end);
  const month = (x: Date) => x.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()}–${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`
    : `${a.getUTCDate()} ${month(a)} – ${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`;
}

export interface ReelSource { sourceName: string; sourceUrl: string }

/** The English video's description: the stories with their primary sources, the honest note, the channel. */
export function reelDescriptionEn(weekLabel: string, headlines: string[], sources: ReelSource[], channelUrl: string, email: string): string {
  const blocks = sources.map((s, i) => [`${i + 1}. ${(headlines[i] ?? s.sourceName).replace(/\s+/g, " ").trim()}`, `Source: ${s.sourceName} — ${s.sourceUrl}`].join("\n"));
  return [
    `The week in artificial intelligence, ${weekLabel}: short, plain and only from primary sources.`,
    blocks.join("\n\n"),
    `Every story is checked against its primary source (the company's official blog, a paper or a regulator's document); the link is next to each story. Spotted a mistake? Tell us in the comments or at ${email}.`,
    `New issues every Monday on AI-TUTOR EDU: ${channelUrl}`,
  ].join("\n\n");
}
