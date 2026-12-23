import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { videoChapters } from "@/lib/youtube-metadata";
import { narrationSeconds } from "@/server/decks/narration-length";
import { SLIDE_PAUSE_SECONDS } from "@/server/decks/video-args";

/**
 * D-164 (marketer's tip, Alex 2026-12-06 "так роби"): chapters in a lesson's YouTube description,
 * from its slide headings and the length of each slide in the video. The video shows every slide
 * for exactly its narration plus a short pause (ADR-049), so the times come from the slides'
 * own MP3 files. No AI call, no paid service. Empty when the lesson has no plan headings or a
 * narration file cannot be read.
 */
/** How long each slide is on screen in the video: its narration MP3 plus the pause after it. */
export async function slideSeconds(family: string, id: string, deck: NarratedDeck): Promise<number[]> {
  return (await narrationSeconds(family, id, deck.slides)).map(length => length + SLIDE_PAUSE_SECONDS);
}

export async function lessonChapters(family: string, id: string, deck: NarratedDeck, known?: number[]): Promise<string> {
  const plan = deck.generated?.plan?.slides ?? [];
  if (!plan.some(s => s.heading?.trim()) || !deck.slides.length) return "";
  try {
    const seconds = known ?? await slideSeconds(family, id, deck);
    // D-176: the brand intro plays before the title slide, so it belongs to «Вступ».
    const intro = deck.video?.intro ?? 0;
    return videoChapters(deck.title, deck.slides.map((_, i) => ({ heading: plan[i]?.heading ?? "", seconds: seconds[i]! + (i === 0 ? intro : 0) })));
  } catch (error) {
    console.error(`youtube chapters skipped: ${(error as Error).message}`);
    return "";
  }
}
