import "server-only";
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  captionChunks, countUp, easeOut, REEL_FPS, REEL_H, REEL_W, type ReelCard, type TimedCard, type WordTime,
} from "@/lib/news-reel";

/**
 * D-250: draws the news cards frame by frame (@napi-rs/canvas → raw frames → ffmpeg) and assembles the
 * reel: hook cards → presenter intro → news cards → presenter outro, the voice, a ducked music bed,
 * transition sounds and word-by-word captions (libass) over everything. No outside footage, no logos.
 */

export interface ReelNews { company: string; source: string }
export interface PresenterClip { file: string; seconds: number; words: WordTime[] }
export interface ReelRenderInput {
  dir: string;
  ffmpeg: string;
  fontsDir: string;
  weekLabel: string;
  lang: "uk" | "en";
  hook: TimedCard[];
  news: TimedCard[];
  /** Voice mp3 per card id. */
  voice: Record<string, string>;
  items: ReelNews[];
  intro: PresenterClip;
  outro: PresenterClip;
  music: string;
}

const PALETTE = { bg: "#050914", bg2: "#0B1736", text: "#FFFFFF", muted: "#A9B8D8", glass: "rgba(255,255,255,0.07)" };
/** Accent per news (1..n); the hook uses the first. */
const ACCENTS = ["#2EE6FF", "#FFB020", "#9B7BFF", "#A3E635", "#FF6FB5", "#2EE6FF", "#FFB020", "#9B7BFF"];
const accentOf = (index: number) => ACCENTS[Math.max(0, index - 1) % ACCENTS.length]!;
const SAFE_X = 84;
const CONTENT_W = REEL_W - SAFE_X * 2 - 40;

type Ctx = import("@napi-rs/canvas").SKRSContext2D;

function rgba(hex: string, a: number) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${a})`;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrap(ctx: Ctx, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/u).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** The largest font size from `sizes` whose wrapped text fits `maxLines`. */
function fit(ctx: Ctx, text: string, font: string, sizes: number[], width: number, maxLines: number) {
  for (const size of sizes) {
    ctx.font = `${size}px ${font}`;
    const lines = wrap(ctx, text, width);
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = sizes[sizes.length - 1]!;
  ctx.font = `${size}px ${font}`;
  return { size, lines: wrap(ctx, text, width).slice(0, maxLines) };
}

/** Moving background: deep navy, three drifting glows (drawn small and scaled up), a slow dot grid. */
function makeBackground(createCanvas: typeof import("@napi-rs/canvas").createCanvas) {
  const small = createCanvas(270, 480);
  const s = small.getContext("2d");
  return (ctx: Ctx, t: number, accent: string) => {
    const g = s.createLinearGradient(0, 0, 0, 480);
    g.addColorStop(0, PALETTE.bg2); g.addColorStop(1, PALETTE.bg);
    s.fillStyle = g; s.fillRect(0, 0, 270, 480);
    const glows: [string, number, number, number][] = [
      [accent, 60 + 40 * Math.sin(t * 0.5), 110 + 30 * Math.cos(t * 0.4), 170],
      ["#7C5CFF", 220 + 30 * Math.cos(t * 0.35), 300 + 40 * Math.sin(t * 0.3), 190],
      ["#1E6BFF", 140 + 50 * Math.sin(t * 0.25 + 1), 430 + 20 * Math.cos(t * 0.5), 160],
    ];
    for (const [color, x, y, r] of glows) {
      const rg = s.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, rgba(color, 0.42)); rg.addColorStop(1, rgba(color, 0));
      s.fillStyle = rg; s.fillRect(0, 0, 270, 480);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 0, 0, REEL_W, REEL_H);
    // Dot grid drifting up.
    ctx.fillStyle = "rgba(255,255,255,0.055)";
    const off = (t * 18) % 54;
    for (let y = -54 + (54 - off); y < REEL_H; y += 54) for (let x = 27; x < REEL_W; x += 54) ctx.fillRect(x, y, 3, 3);
  };
}

interface CardFrame { card: ReelCard; local: number; duration: number; index: number; total: number; source: string; weekLabel: string; lang: "uk" | "en" }

function drawTopBar(ctx: Ctx, f: CardFrame, accent: string) {
  const label = f.lang === "en" ? "AI NEWS" : "НОВИНИ ШІ";
  ctx.font = "34px Unbounded";
  const w = ctx.measureText(label).width + 48;
  roundRect(ctx, SAFE_X, 150, w, 66, 33); ctx.fillStyle = accent; ctx.fill();
  ctx.fillStyle = "#06101F"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillText(label, SAFE_X + 24, 184);
  ctx.font = "40px Nunito"; ctx.fillStyle = PALETTE.muted;
  ctx.fillText(f.weekLabel, SAFE_X + w + 22, 184);
  if (f.index > 0) {
    ctx.textAlign = "right"; ctx.font = "54px Unbounded"; ctx.fillStyle = PALETTE.text;
    ctx.fillText(`${f.index}/${f.total}`, REEL_W - SAFE_X - 60, 180);
    const segW = (220 - (f.total - 1) * 8) / f.total;
    for (let i = 0; i < f.total; i++) {
      roundRect(ctx, REEL_W - SAFE_X - 60 - 220 + i * (segW + 8), 230, segW, 8, 4);
      ctx.fillStyle = i < f.index ? accent : "rgba(255,255,255,0.18)"; ctx.fill();
    }
  }
}

function drawKicker(ctx: Ctx, text: string, accent: string, y: number, p: number) {
  if (!text) return y;
  ctx.save();
  ctx.globalAlpha = easeOut(p * 3);
  const x = SAFE_X - 80 * (1 - easeOut(p * 3));
  ctx.font = "44px Unbounded";
  const w = ctx.measureText(text.toUpperCase()).width + 60;
  roundRect(ctx, x, y, w, 84, 22);
  ctx.fillStyle = rgba(accent, 0.16); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = accent; ctx.stroke();
  ctx.fillStyle = accent; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillText(text.toUpperCase(), x + 30, y + 44);
  ctx.restore();
  return y + 130;
}

/** Lines rise in one after another. */
function drawLines(ctx: Ctx, lines: string[], size: number, font: string, color: string, y: number, local: number, delay: number) {
  ctx.font = `${size}px ${font}`; ctx.textBaseline = "top"; ctx.textAlign = "left";
  const lh = Math.round(size * 1.18);
  lines.forEach((line, i) => {
    const p = easeOut((local - delay - i * 0.09) / 0.35);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha = p; ctx.fillStyle = color;
    ctx.fillText(line, SAFE_X, y + i * lh + 40 * (1 - p));
    ctx.restore();
  });
  return y + lines.length * lh;
}

function glass(ctx: Ctx, x: number, y: number, w: number, h: number, accent: string, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  roundRect(ctx, x, y, w, h, 28);
  ctx.fillStyle = PALETTE.glass; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = rgba(accent, 0.45); ctx.stroke();
  ctx.restore();
}

function drawCard(ctx: Ctx, f: CardFrame, accent: string) {
  const { card, local } = f;
  let y = 380;
  y = drawKicker(ctx, card.kicker, accent, y, local);
  if (card.layout === "bigNumber") {
    const p = Math.min(1, Math.max(0, (local - 0.15) / 0.9));
    ctx.save();
    const fitted = fit(ctx, card.number, "Unbounded", [250, 220, 190, 160, 130], CONTENT_W, 1);
    ctx.font = `${fitted.size}px Unbounded`; ctx.textBaseline = "top"; ctx.textAlign = "left";
    ctx.shadowColor = rgba(accent, 0.65); ctx.shadowBlur = 50;
    ctx.globalAlpha = easeOut(p * 2);
    ctx.fillStyle = accent;
    const scale = 0.85 + 0.15 * easeOut(p * 1.5);
    ctx.translate(SAFE_X, y + 20); ctx.scale(scale, scale);
    ctx.fillText(countUp(card.number, p), 0, 0);
    ctx.restore();
    y += Math.round(fitted.size * 1.15) + 40;
    const label = fit(ctx, card.label, "Nunito", [72, 64, 56], CONTENT_W, 3);
    y = drawLines(ctx, label.lines, label.size, "Nunito", PALETTE.text, y, local, 0.35);
    if (card.title) {
      const t = fit(ctx, card.title, "Nunito", [52, 46], CONTENT_W, 2);
      drawLines(ctx, t.lines, t.size, "Nunito", PALETTE.muted, y + 30, local, 0.55);
    }
    return;
  }
  if (card.title) {
    const big = card.layout === "headline";
    const t = fit(ctx, card.title, "Unbounded", big ? [104, 94, 84, 74, 66] : [76, 68, 60, 54], CONTENT_W, big ? 6 : 3);
    y = drawLines(ctx, t.lines, t.size, "Unbounded", PALETTE.text, y, local, 0.08) + 36;
  }
  if (card.layout === "quote") {
    ctx.save();
    ctx.globalAlpha = easeOut((local - 0.1) / 0.3);
    ctx.font = "220px Unbounded"; ctx.fillStyle = rgba(accent, 0.9); ctx.textBaseline = "top";
    ctx.fillText("“", SAFE_X - 10, y - 40);
    ctx.restore();
    const q = fit(ctx, card.items.join(" ") || card.label, "Nunito", [58, 52, 46], CONTENT_W - 40, 6);
    y = drawLines(ctx, q.lines, q.size, "Nunito", PALETTE.text, y + 150, local, 0.25);
    if (card.label && card.items.length) drawLines(ctx, [`— ${card.label}`], 40, "Nunito", accent, y + 24, local, 0.5);
    return;
  }
  if (card.layout === "list" || card.layout === "compare") {
    card.items.forEach((item, i) => {
      const appear = easeOut((local - 0.3 - i * 0.32) / 0.3);
      if (appear <= 0) return;
      ctx.font = "58px Nunito";
      const lines = card.layout === "compare" ? [item] : wrap(ctx, item, CONTENT_W - 130);
      const h = 70 + lines.length * 70;
      const x = SAFE_X + 60 * (1 - appear);
      glass(ctx, x, y, CONTENT_W, h, accent, appear);
      ctx.save();
      ctx.globalAlpha = appear;
      if (card.layout === "compare" && item.includes("→")) {
        const [before, after] = item.split("→").map(s => s.trim());
        ctx.font = "52px Nunito"; ctx.textBaseline = "middle"; ctx.fillStyle = PALETTE.muted;
        const bw = ctx.measureText(before!).width;
        ctx.fillText(before!, x + 36, y + h / 2);
        ctx.fillRect(x + 36, y + h / 2, bw, 3);
        ctx.fillStyle = accent; ctx.font = "46px Unbounded";
        ctx.fillText("→", x + 56 + bw, y + h / 2);
        ctx.fillStyle = PALETTE.text; ctx.font = "58px Nunito";
        ctx.fillText(after ?? "", x + 130 + bw, y + h / 2);
      } else {
        roundRect(ctx, x + 34, y + 50, 32, 32, 9); ctx.fillStyle = accent; ctx.fill();
        ctx.fillStyle = PALETTE.text; ctx.textBaseline = "top"; ctx.font = "58px Nunito";
        lines.forEach((l, j) => ctx.fillText(l, x + 100, y + 36 + j * 70));
      }
      ctx.restore();
      y += h + 30;
    });
  }
}

/** A huge outlined news number behind the card, drifting slowly: fills the frame without new facts. */
function drawMark(ctx: Ctx, f: CardFrame, accent: string) {
  const mark = f.index > 0 ? String(f.index).padStart(2, "0") : "AI";
  ctx.save();
  ctx.font = "560px Unbounded"; ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = 0.14 * easeOut(f.local / 0.5);
  ctx.lineWidth = 4; ctx.strokeStyle = accent;
  ctx.strokeText(mark, REEL_W + 40 - f.local * 6, 1260);
  ctx.restore();
}

function drawSource(ctx: Ctx, f: CardFrame, accent: string) {
  if (!f.source) return;
  const p = easeOut((f.local - 0.4) / 0.4);
  if (p <= 0) return;
  ctx.save();
  ctx.globalAlpha = p;
  ctx.font = "34px Nunito";
  const text = `${f.lang === "en" ? "Source" : "Джерело"}: ${f.source}`;
  const w = Math.min(CONTENT_W, ctx.measureText(text).width + 90);
  roundRect(ctx, SAFE_X, 1405, w, 70, 35);
  ctx.fillStyle = "rgba(5,9,20,0.72)"; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = rgba(accent, 0.6); ctx.stroke();
  ctx.beginPath(); ctx.arc(SAFE_X + 38, 1440, 9, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
  ctx.fillStyle = PALETTE.text; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillText(text, SAFE_X + 62, 1441);
  ctx.restore();
}

/** A colored band sweeping across at the start of a card: the cut. */
function drawWipe(ctx: Ctx, local: number, accent: string) {
  const p = local / 0.32;
  if (p >= 1) return;
  const x = -REEL_W * 0.6 + easeOut(p) * REEL_W * 2.2;
  ctx.save();
  ctx.globalAlpha = 0.85 * (1 - p);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(x, 0); ctx.lineTo(x + 260, 0); ctx.lineTo(x + 60, REEL_H); ctx.lineTo(x - 200, REEL_H); ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Renders one run of cards to a silent mp4 (frames piped raw into ffmpeg). */
async function renderCards(input: ReelRenderInput, cards: TimedCard[], total: number, out: string) {
  const { createCanvas } = await import("@napi-rs/canvas");
  const { fonts } = await import("@/server/youtube/thumbnail");
  fonts();
  const canvas = createCanvas(REEL_W, REEL_H);
  const ctx = canvas.getContext("2d");
  const background = makeBackground(createCanvas);
  const seconds = cards.reduce((s, c) => s + c.duration, 0);
  const frames = Math.round(seconds * REEL_FPS);
  const proc = spawn(input.ffmpeg, ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${REEL_W}x${REEL_H}`, "-r", String(REEL_FPS), "-i", "-",
    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", "-pix_fmt", "yuv420p", out], { stdio: ["pipe", "ignore", "pipe"] });
  let err = "";
  proc.stderr.on("data", d => { err += String(d); });
  const done = new Promise<void>((resolve, reject) => {
    proc.on("error", reject);
    proc.on("close", code => code === 0 ? resolve() : reject(new Error(`ffmpeg cards: ${err.slice(-400)}`)));
  });
  const first = cards[0]!.start;
  let ci = 0;
  for (let i = 0; i < frames; i++) {
    const t = i / REEL_FPS + first;
    while (ci < cards.length - 1 && t >= cards[ci]!.start + cards[ci]!.duration) ci++;
    const c = cards[ci]!;
    const index = c.card.newsIndex;
    const accent = accentOf(index || 1);
    const item = index > 0 ? input.items[index - 1] : undefined;
    const f: CardFrame = { card: c.card, local: t - c.start, duration: c.duration, index, total, source: item?.source ?? "", weekLabel: input.weekLabel, lang: input.lang };
    background(ctx, t, accent);
    // Content leaves in the card's last 0.15 s.
    const leave = Math.min(1, Math.max(0, (c.duration - f.local) / 0.15));
    drawMark(ctx, f, accent);
    ctx.save();
    ctx.globalAlpha = leave;
    // A slow push-in keeps a held card alive.
    const z = 1 + 0.03 * Math.min(1, f.local / Math.max(1, c.duration));
    ctx.translate(REEL_W / 2, 800); ctx.scale(z, z); ctx.translate(-REEL_W / 2, -800);
    drawCard(ctx, f, accent);
    ctx.restore();
    drawTopBar(ctx, f, accent);
    drawSource(ctx, f, accent);
    drawWipe(ctx, f.local, accent);
    if (!proc.stdin.write(canvas.data())) await new Promise(r => proc.stdin.once("drain", r));
  }
  proc.stdin.end();
  await done;
  return seconds;
}

/** ASS time «h:mm:ss.cc». */
function assTime(s: number) {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, sec = Math.floor(cs / 100) % 60, c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}
const assEscape = (s: string) => s.replace(/[{}\\]/gu, "").replace(/\n/gu, " ");

/** Word-by-word captions for the whole reel: 1–3 words at a time, the spoken word in the accent colour. */
export function captionsAss(parts: { offset: number; words: WordTime[]; accent: string; y: number }[]): string {
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${REEL_W}
PlayResY: ${REEL_H}
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Unbounded,64,&H00FFFFFF,&H00FFFFFF,&H00140A05,&H96000000,-1,0,0,0,100,100,0,0,1,7,3,5,80,140,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const bgr = (hex: string) => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}&`;
  const lines: string[] = [];
  for (const part of parts) {
    const chunks = captionChunks(part.words, 3);
    chunks.forEach((chunk, ci) => {
      const next = chunks[ci + 1];
      const endChunk = next ? Math.min(next[0]!.start, chunk[chunk.length - 1]!.end + 0.6) : chunk[chunk.length - 1]!.end + 0.4;
      chunk.forEach((w, wi) => {
        const start = w.start;
        const end = wi < chunk.length - 1 ? chunk[wi + 1]!.start : endChunk;
        if (end <= start) return;
        const text = chunk.map((x, xi) => {
          const word = assEscape(x.word.toUpperCase());
          return xi === wi ? `{\\c${bgr(part.accent)}\\fscx108\\fscy108}${word}{\\c&H00FFFFFF&\\fscx100\\fscy100}` : word;
        }).join(" ");
        const pop = wi === 0 ? "{\\t(0,90,\\fscx100\\fscy100)\\fscx86\\fscy86}" : "";
        lines.push(`Dialogue: 0,${assTime(part.offset + start)},${assTime(part.offset + end)},Cap,,0,0,0,,{\\pos(${REEL_W / 2 - 30},${part.y})}${pop}${text}`);
      });
    });
  }
  return head + lines.join("\n") + "\n";
}

async function runFfmpeg(bin: string, args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const p = spawn(bin, ["-y", "-loglevel", "error", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", d => { err += String(d); });
    p.on("error", reject);
    p.on("close", code => code === 0 ? resolve() : reject(new Error(`ffmpeg: ${err.slice(-600)}`)));
  });
}

/** Builds the whole reel; returns the mp4 path and its length in seconds. */
export async function renderReel(input: ReelRenderInput): Promise<{ file: string; seconds: number }> {
  const { dir, ffmpeg } = input;
  const total = input.items.length;
  const hookFile = join(dir, "hook.mp4"), newsFile = join(dir, "news.mp4");
  const hookSeconds = await renderCards(input, input.hook, total, hookFile);
  const newsSeconds = await renderCards(input, input.news, total, newsFile);
  const tIntro = hookSeconds, tNews = tIntro + input.intro.seconds, tOutro = tNews + newsSeconds;
  const seconds = tOutro + input.outro.seconds;

  // Voice + sounds + music on one clock.
  const audioInputs: string[] = [];
  const filters: string[] = [];
  const voiceLabels: string[] = [];
  let n = 0;
  const addVoice = (file: string, at: number) => {
    audioInputs.push("-i", file);
    filters.push(`[${n}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${Math.round(at * 1000)}|${Math.round(at * 1000)}[v${n}]`);
    voiceLabels.push(`[v${n}]`);
    n++;
  };
  for (const c of input.hook) addVoice(input.voice[c.card.id]!, c.start - input.hook[0]!.start + 0.05);
  addVoice(input.intro.file, tIntro);
  for (const c of input.news) addVoice(input.voice[c.card.id]!, tNews + c.start - input.news[0]!.start + 0.05);
  addVoice(input.outro.file, tOutro);
  // Transition sounds: a short filtered-noise whoosh at each card start, a soft tick on numbers.
  const cuts = [...input.hook.map(c => c.start - input.hook[0]!.start), tIntro, ...input.news.map(c => tNews + c.start - input.news[0]!.start), tOutro];
  const whoosh = join(dir, "whoosh.wav");
  await runFfmpeg(ffmpeg, ["-f", "lavfi", "-i", "anoisesrc=d=0.38:c=pink:a=0.5", "-af", "highpass=f=900,lowpass=f=6500,afade=t=in:d=0.12,afade=t=out:st=0.14:d=0.24,volume=0.55", "-ar", "44100", "-ac", "2", whoosh]);
  const sfxLabels: string[] = [];
  for (const at of cuts) {
    audioInputs.push("-i", whoosh);
    filters.push(`[${n}:a]adelay=${Math.round(Math.max(0, at - 0.12) * 1000)}|${Math.round(Math.max(0, at - 0.12) * 1000)}[s${n}]`);
    sfxLabels.push(`[s${n}]`);
    n++;
  }
  audioInputs.push("-stream_loop", "-1", "-i", input.music);
  const musicIndex = n++;
  filters.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:normalize=0,volume=1.0,asplit=2[voice][key]`);
  filters.push(`${sfxLabels.join("")}amix=inputs=${sfxLabels.length}:normalize=0[sfx]`);
  filters.push(`[${musicIndex}:a]atrim=0:${seconds.toFixed(2)},aresample=44100,aformat=channel_layouts=stereo,volume=0.32,afade=t=out:st=${Math.max(0, seconds - 1.5).toFixed(2)}:d=1.5[bed]`);
  filters.push(`[bed][key]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350[ducked]`);
  filters.push(`[voice][ducked][sfx]amix=inputs=3:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9[aout]`);
  const audio = join(dir, "audio.m4a");
  await runFfmpeg(ffmpeg, [...audioInputs, "-filter_complex", filters.join(";"), "-map", "[aout]", "-t", seconds.toFixed(2), "-c:a", "aac", "-b:a", "192k", "-ar", "44100", audio]);

  // Captions over every part (the presenter's words too).
  const ass = join(dir, "captions.ass");
  const capParts = [
    ...input.hook.map(c => ({ offset: c.start - input.hook[0]!.start + 0.05, words: c.words, accent: accentOf(1), y: 1335 })),
    { offset: tIntro, words: input.intro.words, accent: accentOf(1), y: 1300 },
    ...input.news.map(c => ({ offset: tNews + c.start - input.news[0]!.start + 0.05, words: c.words, accent: accentOf(c.card.newsIndex), y: 1335 })),
    { offset: tOutro, words: input.outro.words, accent: accentOf(1), y: 1300 },
  ];
  await writeFile(ass, captionsAss(capParts));

  const out = join(dir, "reel.mp4");
  const fontsDir = input.fontsDir.replace(/\\/gu, "/").replace(/:/gu, "\\:");
  const assPath = ass.replace(/\\/gu, "/").replace(/:/gu, "\\:");
  await runFfmpeg(ffmpeg, [
    "-i", hookFile, "-i", input.intro.file, "-i", newsFile, "-i", input.outro.file, "-i", audio,
    "-filter_complex",
    ["[0:v]", "[1:v]", "[2:v]", "[3:v]"].map((v, i) => `${v}scale=${REEL_W}:${REEL_H},fps=${REEL_FPS},format=yuv420p,setsar=1[p${i}]`).join(";")
      + `;[p0][p1][p2][p3]concat=n=4:v=1:a=0[cat];[cat]subtitles=${assPath}:fontsdir=${fontsDir}[vout]`,
    "-map", "[vout]", "-map", "4:a", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(REEL_FPS),
    "-c:a", "copy", "-movflags", "+faststart", "-t", seconds.toFixed(2), out,
  ]);
  return { file: out, seconds };
}
