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
function fonts() {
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

function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** The lesson cover as a JPEG (YouTube's limit is 2 MB). `picture`: the lesson's own image, if any. */
export async function lessonThumbnail(input: { title: string; subject: string | null; grade?: number | null; picture?: Buffer; chip?: string }) {
  fonts();
  const color = thumbColor(input.subject);
  const ink = light(color) ? "#2B2A28" : "#FFFFFF";
  const canvas = createCanvas(THUMB_W, THUMB_H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  // A soft lighter wave behind the text (no hard frames, brand book).
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.beginPath(); ctx.arc(120, 760, 420, 0, Math.PI * 2); ctx.fill();

  // The lesson's picture on the right, cut by a gentle diagonal.
  const left = 600;
  if (input.picture) {
    const img = await loadImage(input.picture);
    const w = THUMB_W - left + 80, h = THUMB_H;
    const scale = Math.max(w / img.width, h / img.height);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(left + 70, 0); ctx.lineTo(THUMB_W, 0); ctx.lineTo(THUMB_W, THUMB_H); ctx.lineTo(left - 30, THUMB_H); ctx.closePath(); ctx.clip();
    ctx.drawImage(img, left - 30 + (w - img.width * scale) / 2, (h - img.height * scale) / 2, img.width * scale, img.height * scale);
    ctx.restore();
    ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(left + 70, -10); ctx.lineTo(left - 30, THUMB_H + 10); ctx.stroke();
  } else {
    // No picture in the lesson: a large «Вогник» on a light circle keeps the cover full.
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath(); ctx.arc(980, 360, 300, 0, Math.PI * 2); ctx.fill();
    const big = await loadImage(await mascotPng("think", 900));
    ctx.drawImage(big, 755, 120, 450, 450);
  }

  // Chip: «Історія · N клас».
  const chip = (input.chip ?? `${input.subject ? prettySubject(input.subject) : "Урок"}${input.grade ? ` · ${input.grade} клас` : ""}`).toUpperCase();
  ctx.font = "30px Nunito";
  const cw = ctx.measureText(chip).width + 48;
  roundRect(ctx, 56, 52, cw, 58, 29);
  ctx.fillStyle = ink === "#FFFFFF" ? "#FFFFFF" : "#2B2A28"; ctx.fill();
  ctx.fillStyle = ink === "#FFFFFF" ? color : "#FFFFFF";
  ctx.textBaseline = "middle";
  ctx.fillText(chip, 80, 82);

  // The topic, as large as it fits.
  const title = videoTitle(input.title.replace(/\s+\|\s+[^|]*$/u, ""));
  const box = { x: 56, y: 148, w: left - 56 - 40, h: 400 };
  const fit = fitTitle(ctx, title, box.w, box.h);
  ctx.font = `${fit.size}px Unbounded`;
  ctx.textBaseline = "top";
  ctx.shadowColor = "rgba(0,0,0,0.18)"; ctx.shadowOffsetY = 3; ctx.shadowBlur = 6;
  ctx.fillStyle = ink;
  fit.lines.forEach((line, i) => ctx.fillText(line, box.x, box.y + i * fit.lineHeight));
  ctx.shadowColor = "transparent";

  // «Вогник» and the wordmark.
  const mascot = await loadImage(await mascotPng("joy", 240));
  ctx.drawImage(mascot, 44, 572, 120, 120);
  ctx.textBaseline = "alphabetic";
  ctx.font = "40px Unbounded";
  ctx.fillStyle = ink === "#FFFFFF" ? "#FFE08A" : "#FFFFFF";
  ctx.fillText("AI", 170, 640);
  const ai = ctx.measureText("AI").width;
  ctx.fillStyle = ink;
  ctx.fillText("-TUTOR", 170 + ai, 640);
  ctx.font = "24px Nunito";
  ctx.fillText("ШІ-репетитор українською", 172, 676);
  return canvas.encode("jpeg", 90);
}
