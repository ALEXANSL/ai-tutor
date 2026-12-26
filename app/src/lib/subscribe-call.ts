/**
 * D-260 (Alex 2026-12-26 «на деяких відео вискакують банери про підписку»): one place for how our
 * videos ask viewers to subscribe. YouTube's own tools (end screen, watermark, cards) are switched
 * off on made-for-kids videos, so the banner is drawn into the picture itself: once per video, for
 * a few seconds, after the viewer has already got something useful. Pure, no I/O.
 */
import type { DeckVoiceOptions } from "./deck-opening";

/** The average view is just under two minutes, so the banner comes after the first one. */
export const BANNER_AFTER_SECONDS = 60;
/** A shorter video gets no banner in the middle: the last slide asks anyway. */
export const BANNER_MIN_VIDEO_SECONDS = 120;
export const BANNER_SECONDS = 6;
/** The banner shows at the end of its slide, when the words under it are already read. */
export const BANNER_BEFORE_END = 0.5;
/** A slide shorter than this cannot hold the banner without hiding its text too early. */
export const BANNER_SLIDE_MIN_SECONDS = 9;
export const bannerFrom = (slideSeconds: number) => Math.round((slideSeconds - BANNER_SECONDS - BANNER_BEFORE_END) * 100) / 100;
/** Characters of narration a voice reads in a second, roughly. */
const CHARS_PER_SECOND = 14;

/** The words on the banner and on its button. */
export function subscribeWords(course: DeckVoiceOptions = {}) {
  if (course.language === "en") return { line: "Finding this useful?", button: "Subscribe" };
  return course.audience === "adult" ? { line: "Корисно? Далі буде більше", button: "Підписатися" } : { line: "Цікаво? Далі буде більше", button: "Підписатися" };
}

/** The slide that carries the banner (0-based), or null for a short video. Estimated from the text,
 * because a video is rendered in parts that do not know each other's lengths. */
export function bannerSlide(slides: readonly { narration: string }[]): number | null {
  const lengths = slides.map(s => s.narration.length / CHARS_PER_SECOND);
  if (lengths.reduce((a, b) => a + b, 0) < BANNER_MIN_VIDEO_SECONDS) return null;
  let at = 0;
  for (const [index, length] of lengths.entries()) {
    // Never the title slide, never the last one (it asks in words).
    if (index > 0 && index < slides.length - 1 && at >= BANNER_AFTER_SECONDS && length >= BANNER_SLIDE_MIN_SECONDS) return index;
    at += length;
  }
  return null;
}

/** The channel address that opens YouTube's own «subscribe?» question (computer browsers). */
export const subscribeUrl = (handle: "AI-TUTOR-UA" | "AI-TUTOR-EDU") => `https://www.youtube.com/@${handle}?sub_confirmation=1`;
