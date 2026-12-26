import "server-only";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import type { DeckVoiceOptions } from "@/lib/deck-opening";
import { subscribeWords } from "@/lib/subscribe-call";
import { fonts, roundRect } from "@/server/youtube/thumbnail";
import { mascotPng } from "./mascot";

/** The red subscribe button drawn by code, centred at x, y. Returns its width. */
export function subscribeButton(ctx: SKRSContext2D, text: string, x: number, y: number, height: number) {
  ctx.save();
  const size = Math.round(height * 0.46);
  ctx.font = `${size}px Nunito`;
  const width = ctx.measureText(text).width + height * 1.1;
  roundRect(ctx, x - width / 2, y - height / 2, width, height, height / 2);
  ctx.fillStyle = "#D92D20"; ctx.fill();
  ctx.fillStyle = "#FFFFFF"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + size * 0.04);
  ctx.restore();
  return width;
}

export const BANNER_W = 470, BANNER_H = 124;

/** D-260: the banner over a lesson slide: Вогник, one line and the button on a white card (PNG, transparent around). */
export async function subscribeBanner(course: DeckVoiceOptions = {}) {
  fonts();
  const words = subscribeWords(course);
  const canvas = createCanvas(BANNER_W, BANNER_H), ctx = canvas.getContext("2d");
  ctx.save();
  ctx.shadowColor = "rgba(20,18,30,0.35)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
  roundRect(ctx, 10, 8, BANNER_W - 20, BANNER_H - 22, 24);
  ctx.fillStyle = "#FFFFFF"; ctx.fill();
  ctx.restore();
  ctx.drawImage(await loadImage(await mascotPng("joy", 200)), 20, 14, 88, 88);
  ctx.fillStyle = "#2B2A28"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "24px Nunito";
  ctx.fillText(words.line, 282, 34);
  subscribeButton(ctx, words.button, 282, 74, 46);
  return canvas.encode("png");
}
