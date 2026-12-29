import "server-only";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { send } from "@vercel/queue";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { seededRoute, type Model } from "@/server/ai/seeded-route";
import { getServerSecret } from "@/server/env";
import { promptSection } from "@/server/prompt-sections";
import { createServiceClient } from "@/server/supabase/clients";
import { ffmpegBinary, VIDEO_BUCKET } from "@/server/decks/video";
import type { ModelRoute } from "@/server/ai/types";
import {
  cardTimeline, reelCheckSchema, reelScriptSchema, scriptProblems, sourceLine, weekLabelEn, wordsFromAlignment,
  REEL_LANGS, REEL_TTS_MODEL, REEL_VOICE_ID, type ReelCheck, type ReelLang, type ReelScript, type WordTime,
} from "@/lib/news-reel";
import type { VerifiedNews } from "@/lib/ai-news";
import { readNewsIssue, saveNewsIssue, type NewsIssue } from "./store";
import { renderReel } from "./reel-render";

/**
 * D-250 (Alex 2026-12-21): the weekly issue as a vertical video with a presenter, in Ukrainian and
 * English (Alex: «новини на ютюб має сенс дублювати і англійською»). Steps on the issue:
 * writing (per language: GPT-6 Astra writes the script and storyboard → the code's own checks →
 * Claude checks every claim against the verified facts; up to 3 rounds, then that language is held)
 * → rendering (the queue function with ffmpeg: voice with word timings, cards, presenter clips, music,
 * captions) → review (Alex's «Опублікувати» while the format is new) → uploading → published.
 */
const ASTRA: Model = { provider: "openai", model: "gpt-6-astra" };
const OPUS: Model = { provider: "anthropic", model: "claude-opus-5-5" };
const MAX_ROUNDS = 3;
export const REEL_TOPIC = "news-reel";

export interface IssueReel {
  lang: ReelLang;
  state: "writing" | "render" | "ready" | "held";
  rounds: number;
  script?: ReelScript;
  check?: ReelCheck & { model: string };
  notes?: string;
  video?: { path: string; seconds: number; at: string };
  videoId?: string;
  error?: string;
}

const withRoute = (route: ModelRoute) => ({ ...defaultRouterDeps, loadRoute: async () => route });

/** The verified news as the writer and the checker see them (numbered `n` in the issue's order). */
export function reelNews(items: VerifiedNews[]) {
  return items.map((item, i) => ({
    n: i + 1, company: item.company, headline: item.headline, publishedDate: item.publishedDate,
    sourceName: item.sourceName, sourceUrl: item.sourceUrl, facts: item.facts, quotes: item.quotes,
  }));
}

/** One round for one language: write (or rewrite with notes), the code's checks, then the fact check. */
export async function writeReelRound(family: string, id: string, issue: NewsIssue, lang: ReelLang): Promise<IssueReel> {
  const reel: IssueReel = issue.reels?.[lang] ?? { lang, state: "writing", rounds: 0 };
  const news = reelNews(issue.verified);
  const week = lang === "en" ? weekLabelEn(issue.week.start, issue.week.end) : issue.week.label;
  const writer = await seededRoute(family, `news.reel.${lang}`, { primary: ASTRA, fallback: OPUS, maxTokens: 16000 }, 240_000);
  const written = await callStructured(`news.reel.${lang}`, {
    system: promptSection("news_reel.md", `script_${lang}`),
    prompt: JSON.stringify({ lang, week, news, ...(reel.notes ? { notes: reel.notes, previous: reel.script } : {}) }).slice(0, 100_000),
    schema: reelScriptSchema,
  }, { familyId: family, ref: { table: "jobs", id } }, withRoute(writer));
  const script = written.result;
  let cost = written.costUsd;
  const rounds = reel.rounds + 1;
  const own = scriptProblems(script, news.length);
  let next: IssueReel;
  if (own.length) {
    next = { ...reel, rounds, script, notes: own.join("\n"), state: rounds >= MAX_ROUNDS ? "held" : "writing", error: rounds >= MAX_ROUNDS ? `Сценарій не пройшов перевірку коду: ${own.join(" ")}`.slice(0, 600) : undefined };
  } else {
    const checker = await seededRoute(family, "news.reel.check", { primary: OPUS, fallback: ASTRA, maxTokens: 8000 }, 200_000);
    const checked = await callStructured("news.reel.check", {
      system: promptSection("news_reel.md", "check"),
      prompt: JSON.stringify({ lang, news, order: script.order, cards: script.cards.map(c => ({ id: c.id, newsIndex: c.newsIndex, voice: c.voice, screen: [c.kicker, c.title, c.number, c.label, ...c.items].filter(Boolean) })) }).slice(0, 100_000),
      schema: reelCheckSchema,
    }, { familyId: family, ref: { table: "jobs", id } }, withRoute(checker));
    cost += checked.costUsd;
    const check = { ...checked.result, model: `${checked.model.provider}/${checked.model.model}` };
    const pass = check.verdict === "pass";
    const notes = check.problems.map(p => `Картка ${p.card}: ${p.problem} Виправлення: ${p.fix}`).join("\n");
    next = { ...reel, rounds, script, check, notes: pass ? undefined : notes, state: pass ? "render" : rounds >= MAX_ROUNDS ? "held" : "writing",
      error: !pass && rounds >= MAX_ROUNDS ? `Перевірка фактів не пройдена після ${rounds} спроб: ${notes}`.slice(0, 800) : undefined };
  }
  const fresh = (await readNewsIssue(family, id)) ?? issue;
  await saveNewsIssue(family, id, fresh, {
    reels: { ...(fresh.reels ?? {}), [lang]: next }, costUsd: fresh.costUsd + cost,
    models: { ...(fresh.models ?? {}), [`reel_${lang}`]: `${written.model.provider}/${written.model.model}` },
  });
  return next;
}

/** Languages still being written, in order (Ukrainian first). */
export const reelsToWrite = (issue: NewsIssue) => REEL_LANGS.filter(l => (issue.reels?.[l]?.state ?? "writing") === "writing");
export const reelsToRender = (issue: NewsIssue) => REEL_LANGS.filter(l => issue.reels?.[l]?.state === "render");

/** Asks the render function (the one with ffmpeg) to make the next video of the issue. */
export async function kickReelRender(family: string, id: string, key: string) {
  await send(REEL_TOPIC, { familyId: family, id }, { idempotencyKey: `reel-${id}-${key}`, retentionSeconds: 86_400 });
}

interface Alignment { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }

/** The presenter's voice for one card, with word timings for the captions. */
async function voiceCard(text: string, lang: ReelLang, fetchImpl: typeof fetch = fetch): Promise<{ audio: Buffer; words: WordTime[]; seconds: number }> {
  const key = getServerSecret("ELEVENLABS_API_KEY");
  if (!key) throw new Error("ElevenLabs не налаштовано: немає ключа.");
  const res = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${REEL_VOICE_ID}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "content-type": "application/json", "xi-api-key": key },
    body: JSON.stringify({ text, model_id: REEL_TTS_MODEL, language_code: lang, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true, speed: 1.08 } }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const reason = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`ElevenLabs ${res.status}${/quota|credit/iu.test(reason) ? ": закінчилися кредити озвучення" : ""}: ${reason}`);
  }
  const json = await res.json() as { audio_base64: string; alignment: Alignment };
  const words = wordsFromAlignment(json.alignment);
  return { audio: Buffer.from(json.audio_base64, "base64"), words, seconds: json.alignment.character_end_times_seconds.at(-1) ?? 0 };
}

/** The fixed presenter clips (made once in ElevenLabs, the same face and voice every week). */
const PRESENTER: Record<ReelLang, { intro: { file: string; seconds: number; words: [string, number, number][] }; outro: { file: string; seconds: number; words: [string, number, number][] } }> = {
  uk: {
    intro: { file: "presenter-intro-uk.mp4", seconds: 6.2, words: [["Привіт!", 0, 0.56], ["Це", 0.88, 1.04], ["новини", 1.16, 1.44], ["штучного", 1.52, 2], ["інтелекту", 2.08, 2.64], ["за", 2.8, 2.96], ["тиждень.", 3.04, 3.72], ["Коротко", 3.92, 4.4], ["про", 4.48, 4.64], ["головне —", 4.68, 5.573], ["поїхали!", 5.627, 6.4]] },
    outro: { file: "presenter-outro-uk.mp4", seconds: 9.32, words: [["Це", 0, 0.16], ["все", 0.24, 0.48], ["на", 0.56, 0.64], ["цей", 0.68, 0.8], ["тиждень.", 0.88, 1.52], ["Посилання", 1.68, 2.24], ["на", 2.28, 2.32], ["всі", 2.36, 2.56], ["джерела —", 2.68, 3.32], ["в", 3.36, 3.44], ["описі.", 3.52, 4.2], ["Підписуйтеся", 4.4, 5.2], ["на", 5.32, 5.44], ["Ей-Ай", 5.52, 5.92], ["Тьютор", 6, 6.4], ["Еду:", 6.48, 7], ["новий", 7.2, 7.52], ["випуск —", 7.6, 8.373], ["щопонеділка!", 8.427, 9.52]] },
  },
  en: {
    intro: { file: "presenter-intro-en.mp4", seconds: 4.69, words: [["Hi!", 0, 0.56], ["This", 0.72, 0.88], ["is", 0.96, 1.04], ["AI", 1.2, 1.44], ["News", 1.52, 1.76], ["This", 1.88, 2], ["Week.", 2.08, 2.64], ["Here's", 2.72, 2.88], ["what", 2.96, 3.04], ["matters —", 3.12, 3.973], ["let's", 4.027, 4.16], ["go!", 4.24, 4.69]] },
    outro: { file: "presenter-outro-en.mp4", seconds: 7.89, words: [["That's", 0, 0.28], ["it", 0.32, 0.4], ["for", 0.48, 0.56], ["this", 0.64, 0.8], ["week.", 0.88, 1.2], ["Links", 1.52, 1.76], ["to", 1.84, 1.92], ["every", 2, 2.24], ["source", 2.32, 2.64], ["are", 2.72, 2.8], ["in", 2.88, 2.96], ["the", 3, 3.04], ["description.", 3.36, 3.88], ["Subscribe", 4.08, 4.56], ["to", 4.64, 4.8], ["AI", 4.88, 5.12], ["Tutor", 5.2, 5.52], ["Edu —", 5.6, 6.267], ["a", 6.293, 6.32], ["new", 6.4, 6.56], ["issue", 6.64, 7.04], ["every", 7.12, 7.36], ["Monday!", 7.44, 7.89]] },
  },
};
const asWords = (w: [string, number, number][]) => w.map(([word, start, end]) => ({ word, start, end }));

export const reelVideoPath = (family: string, id: string, lang: ReelLang) => `${family}/news/${id}-${lang}.mp4`;

/**
 * 2026-12-29: a try killed at the time limit never reaches its `finally`, so its work folder stays in
 * /tmp of the warm instance; after one such try the next ones ran out of disk ("No space left on device").
 */
async function removeStaleReelDirs(maxAgeMs = 15 * 60_000) { // longer than the 800 s limit, so a live render is never touched
  const root = tmpdir();
  const names = await readdir(root).catch(() => [] as string[]);
  for (const name of names.filter(n => n.startsWith("reel-"))) {
    const path = join(root, name);
    const info = await stat(path).catch(() => null);
    if (info && Date.now() - info.mtimeMs > maxAgeMs) await rm(path, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Makes one language's video (called in the function that has ffmpeg). Returns false when nothing was left to render. */
export async function renderNextReel(family: string, id: string): Promise<boolean> {
  const issue = await readNewsIssue(family, id);
  if (!issue || issue.state !== "rendering") return false;
  const lang = reelsToRender(issue)[0];
  if (!lang) return false;
  const reel = issue.reels![lang]!;
  const script = reel.script!;
  const ffmpeg = ffmpegBinary();
  if (!ffmpeg) throw new Error("ffmpeg недоступний у цій функції.");
  await removeStaleReelDirs();
  const dir = await mkdtemp(join(tmpdir(), "reel-"));
  try {
    const voice: Record<string, string> = {};
    const timed = [];
    for (const card of script.cards) {
      const v = await voiceCard(card.voice, lang);
      const file = join(dir, `${card.id.replace(/[^\w-]/gu, "_")}.mp3`);
      await writeFile(file, v.audio);
      voice[card.id] = file;
      timed.push({ card, voiceSeconds: v.seconds + 0.1, words: v.words });
    }
    const all = cardTimeline(timed);
    const items = script.order.map(n => issue.verified[n - 1]!);
    const assets = join(process.cwd(), "assets/news");
    const clips = PRESENTER[lang];
    const out = await renderReel({
      dir, ffmpeg, fontsDir: join(process.cwd(), "assets/fonts"), lang,
      weekLabel: lang === "en" ? weekLabelEn(issue.week.start, issue.week.end).replace(/\s\d{4}$/u, "") : issue.week.label.replace(/\s\d{4}$/u, ""),
      hook: all.filter(c => c.card.newsIndex === 0), news: all.filter(c => c.card.newsIndex > 0), voice,
      items: items.map(i => ({ company: i.company, source: sourceLine(i.sourceUrl, i.publishedDate) })),
      intro: { file: join(assets, clips.intro.file), seconds: clips.intro.seconds, words: asWords(clips.intro.words) },
      outro: { file: join(assets, clips.outro.file), seconds: clips.outro.seconds, words: asWords(clips.outro.words) },
      music: join(assets, "music-bed.mp3"),
    });
    const path = reelVideoPath(family, id, lang);
    const upload = await createServiceClient().storage.from(VIDEO_BUCKET).upload(path, await readFile(out.file), { contentType: "video/mp4", upsert: true });
    if (upload.error) throw new Error(`Не вдалося зберегти відео: ${upload.error.message}`);
    const fresh = (await readNewsIssue(family, id))!;
    const reels = { ...(fresh.reels ?? {}), [lang]: { ...reel, state: "ready" as const, video: { path, seconds: Math.round(out.seconds * 10) / 10, at: new Date().toISOString() }, error: undefined } };
    const left = REEL_LANGS.some(l => reels[l]?.state === "render");
    await saveNewsIssue(family, id, fresh, { reels, renderAt: new Date().toISOString(), ...(left ? {} : { state: "review" as const }) });
    return left;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
