import "server-only";
import { join } from "node:path";
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { mascotPng } from "@/server/decks/mascot";
import { prettySubject, videoTitle } from "@/lib/youtube-metadata";

/**
 * D-163 (Alex 2026-12-06: "the covers are not quite for YouTube… one title design per subject adds
 * seriousness"): one cover template for every lesson, drawn by code (no cost). Brand book v1: the
 * subject's colour, the topic in Unbounded, a «Предмет · N клас» chip in Nunito, «Вогник» and the
 * AI-TUTOR wordmark, the lesson's own picture on the right. 1280×720, readable at phone size.
 */
export const THUMB_W = 1280, THUMB_H = 720;

const SUBJECT_COLORS: [RegExp, string][] = [
  [/математ|алгебр|геометр/iu, "#3BA9FF"], [/українськ\S* мов/iu, "#F2A900"], [/українськ\S* літ/iu, "#FF7A50"],
  [/зарубіжн|світов\S* літ/iu, "#7C6CF0"], [/істор/iu, "#C0662E"], [/географ/iu, "#22A66E"], [/природ/iu, "#2EC4B6"],
  [/англ/iu, "#E5487D"], [/німец/iu, "#1FA89B"], [/інформат/iu, "#5B4FD6"], [/мистецт/iu, "#E5487D"],
];
export const thumbColor = (subject: string | null) => SUBJECT_COLORS.find(([re]) => re.test(subject ?? ""))?.[1] ?? "#FF7A50";

let fontsReady = false;
export function fonts() {
  if (fontsReady) return;
  const dir = join(process.cwd(), "assets/fonts");
  GlobalFonts.registerFromPath(join(dir, "Unbounded-Bold.ttf"), "Unbounded");
  GlobalFonts.registerFromPath(join(dir, "Nunito-Bold.ttf"), "Nunito");
  fontsReady = true;
}

function light(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.45;
}

/** Wraps `text` into at most `maxLines` lines of `width`, at the largest size from `sizes` that fits. */
export function fitTitle(ctx: Pick<SKRSContext2D, "font" | "measureText">, text: string, width: number, height: number, sizes = [84, 76, 68, 60, 54, 48, 44]) {
  const words = text.split(/\s+/).filter(Boolean);
  for (const size of sizes) {
    ctx.font = `${size}px Unbounded`;
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= width || !line) line = next;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    const lineHeight = Math.round(size * 1.14);
    if (lines.every(l => ctx.measureText(l).width <= width) && lines.length * lineHeight <= height) return { size, lines, lineHeight };
  }
  const size = sizes[sizes.length - 1]!;
  ctx.font = `${size}px Unbounded`;
  const lineHeight = Math.round(size * 1.14), max = Math.floor(height / lineHeight);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length > max) { lines.length = max; lines[max - 1] = `${lines[max - 1]!.replace(/[\s,.:;—-]+\S*$/u, "")}…`; }
  return { size, lines, lineHeight };
}

export function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/**
 * Alex 2026-12-08 (CTR 0.67%: «обкладинки так»): the words on the cover are few and big. The
 * topic before the colon («Крит, Кносс і Мікени: міфи…» → «Крит, Кносс і Мікени»), at most
 * five words, cut at a comma where it can be; the full title stays in the video's title under the cover.
 */
export function coverText(title: string) {
  // D-208: «Твір (Автор): …» — the cover names the work, never the author (statistics 17.12).
  let t = videoTitle(title.replace(/\s+\|\s+[^|]*$/u, "")).replace(/\s*\([^)]*\)/gu, "").replace(/\s+/g, " ").trim();
  const head = t.split(/:\s+/u)[0]!.trim();
  if (head.split(" ").length >= 2) t = head;
  // «Куди зникло 31 грудня? Новорічна подорож…»: the question alone; six short words stay whole
  // («Як святкують Різдво в різних країнах» was cut to «…в різних», 2026-12-23).
  const question = /^(.+?[?!])\s/u.exec(t)?.[1];
  if (question && question.split(" ").length >= 3) t = question;
  const n = t.split(" ").length;
  if (n <= 5 || (n === 6 && t.length <= 42)) return t;
  // Longer: cut at a comma (a whole list item), else after five words.
  const parts = t.split(/,\s+/u);
  let short = parts[0]!;
  for (const part of parts.slice(1)) {
    const next = `${short}, ${part}`;
    if (next.split(" ").length > 5) break;
    short = next;
  }
  return short.split(" ").length >= 2 && short.split(" ").length <= 5 ? short : t.split(" ").slice(0, 5).join(" ").replace(/[\s,.;—-]+$/u, "");
}

/** Thick dark outline under white letters: readable on any picture, even at phone size. */
export function outlined(ctx: SKRSContext2D, text: string, x: number, y: number, fill: string, size: number) {
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(20,18,30,0.92)";
  ctx.lineWidth = Math.max(8, Math.round(size * 0.16));
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/** The cover as a JPEG (YouTube's limit is 2 MB). `picture`: the lesson's own image, if any.
 * v2 (Alex 2026-12-08): the picture fills most of the cover, brighter; a short title in big
 * outlined letters; a yellow grade sticker; a larger Вогник. */
export async function lessonThumbnail(input: { title: string; subject: string | null; grade?: number | null; picture?: Buffer; chip?: string; adult?: boolean;
  /** D-261: words written for this cover (drawn as they are), and how wide and which part of the picture to show. */
  words?: string; left?: number; focusY?: number }) {
  fonts();
  // D-232: adult course modules (@AI-TUTOR-EDU): the channel's night colour, no Вогник, «AI-TUTOR EDU».
  const color = input.adult ? "#1B1830" : thumbColor(input.subject);
  const canvas = createCanvas(THUMB_W, THUMB_H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  // The picture: the right two thirds, brighter and more saturated; the subject colour fades into it.
  const left = input.left ?? 430;
  if (input.picture) {
    const img = await loadImage(input.picture);
    const w = THUMB_W - left, h = THUMB_H;
    const scale = Math.max(w / img.width, h / img.height);
    ctx.save();
    // D-208: a wide picture used to spill left of its area and show as a stripe in the colour panel.
    ctx.beginPath(); ctx.rect(left, 0, w, h); ctx.clip();
    ctx.filter = "saturate(1.3) brightness(1.08) contrast(1.05)";
    ctx.drawImage(img, left + (w - img.width * scale) / 2, (h - img.height * scale) * (input.focusY ?? 0.5), img.width * scale, img.height * scale);
    ctx.restore();
    const reach = input.left === undefined ? 330 : 430;
    const fade = ctx.createLinearGradient(left - 10, 0, left + reach, 0);
    fade.addColorStop(0, color); fade.addColorStop(0.45, `${color}CC`); fade.addColorStop(1, `${color}00`);
    ctx.fillStyle = fade;
    ctx.fillRect(left - 10, 0, reach + 10, THUMB_H);
  } else {
    const glow = ctx.createRadialGradient(930, 340, 40, 930, 340, 420);
    glow.addColorStop(0, input.adult ? "rgba(46,196,182,0.35)" : "rgba(255,255,255,0.55)"); glow.addColorStop(1, input.adult ? "rgba(46,196,182,0)" : "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, THUMB_W, THUMB_H);
    const big = await loadImage(await mascotPng(input.adult ? "calm" : "think", 900));
    ctx.drawImage(big, 690, 70, 520, 520);
  }
  // A light ray behind the text keeps the left side bright, not flat.
  const ray = ctx.createLinearGradient(0, 0, 0, THUMB_H);
  ray.addColorStop(0, "rgba(255,255,255,0.22)"); ray.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = ray;
  // Not on a hand-made cover: its picture runs under the words, and the ray's edge would show on it.
  if (input.left === undefined) ctx.fillRect(0, 0, input.adult && !input.picture ? THUMB_W : left + 200, THUMB_H);

  // The yellow sticker: «ІСТОРІЯ · N КЛАС», slightly tilted.
  const chip = (input.chip ?? `${input.subject ? prettySubject(input.subject) : "Урок"}${input.grade ? ` · ${input.grade} клас` : ""}`).toUpperCase();
  ctx.save();
  ctx.translate(48, 40); ctx.rotate(-0.035);
  ctx.font = "34px Nunito";
  const cw = ctx.measureText(chip).width + 52;
  ctx.shadowColor = "rgba(0,0,0,0.25)"; ctx.shadowOffsetY = 4; ctx.shadowBlur = 8;
  roundRect(ctx, 0, 0, cw, 66, 33);
  ctx.fillStyle = "#FFD43B"; ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#2B2A28"; ctx.textBaseline = "middle";
  ctx.fillText(chip, 26, 35);
  ctx.restore();

  // The short title: big white letters with a dark outline, over the colour and the picture's edge.
  const text = input.words ?? coverText(input.adult ? input.title.replace(/^\s*(Модуль|Module)\s+\d+\.\s*/iu, "") : input.title);
  const box = { x: 52, y: 140, w: 720, h: 420 };
  const fit = fitTitle(ctx, text, box.w, box.h, [124, 112, 100, 90, 80, 72, 64, 56]);
  ctx.font = `${fit.size}px Unbounded`;
  ctx.textBaseline = "top";
  const top = box.y + Math.max(0, (box.h - fit.lines.length * fit.lineHeight) / 2);
  fit.lines.forEach((line, i) => outlined(ctx, line, box.x, top + i * fit.lineHeight, i === 0 ? "#FFFFFF" : "#FFF3B0", fit.size));

  if (input.adult) {
    ctx.textBaseline = "alphabetic";
    ctx.font = "34px Unbounded";
    outlined(ctx, "AI", 52, 676, "#FF7A50", 34);
    const a = ctx.measureText("AI").width;
    outlined(ctx, "-TUTOR", 52 + a, 676, "#FFFFFF", 34);
    const t = ctx.measureText("-TUTOR").width;
    outlined(ctx, " EDU", 52 + a + t, 676, "#2EC4B6", 34);
    return canvas.encode("jpeg", 90);
  }
  // «Вогник» peeking from the bottom corner, and the small wordmark.
  const mascot = await loadImage(await mascotPng("joy", 360));
  ctx.drawImage(mascot, 30, 560, 160, 160);
  ctx.textBaseline = "alphabetic";
  ctx.font = "34px Unbounded";
  outlined(ctx, "AI", 196, 676, "#FFD43B", 34);
  const ai = ctx.measureText("AI").width;
  outlined(ctx, "-TUTOR", 196 + ai, 676, "#FFFFFF", 34);
  return canvas.encode("jpeg", 90);
}
