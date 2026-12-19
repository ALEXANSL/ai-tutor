import "server-only";
import { isNewsDeck, type NarratedDeck } from "@/lib/narrated-deck";
import type { DeckShort, ShortListRow } from "@/lib/youtube-short";
import { forFamily } from "@/server/db/family-scope";
import { createServiceClient } from "@/server/supabase/clients";

/** D-211: where a lesson's Short is kept (the video_lessons bucket, next to the lesson's MP4). */
export const shortPath = (family: string, id: string) => `${family}/presentations/${id}/short.mp4`;

/**
 * Can a Short be made from this deck now (a ready lesson or, D-239, adult course module with its MP4)?
 * Never from a «Від автора» digest or a weekly news issue (old news makes a poor Short).
 */
export function shortPossible(deck: NarratedDeck) {
  return deck.state === "ready" && deck.video?.state === "ready" && !deck.digest && !isNewsDeck(deck) && deck.slides.length > 0;
}

/** The patch that asks for a (new) Short; `again`: another moment than the current one. */
export function shortRequest(deck: NarratedDeck, again: boolean): { short: DeckShort } {
  const old = deck.short;
  const tried = [...(old?.tried ?? []), ...(again && old?.slides.length ? [old.slides] : [])].slice(-20);
  return { short: { state: "planning", slides: [], hook: "", title: "", tried, at: new Date().toISOString(), youtube: null } };
}

export async function signedShortUrl(family: string, id: string) {
  const { data, error } = await createServiceClient().storage.from("video_lessons").createSignedUrl(shortPath(family, id), 3600);
  if (error || !data) throw new Error("Шортс недоступний.");
  return data.signedUrl;
}

/**
 * D-241: the Shorts of lessons already on a channel, for the list in «Майстерня YouTube». Only rows
 * whose small deck_card says the lesson is on YouTube are read, and of those only `payload->short`.
 */
export async function listDeckShorts(family: string, adultIds: ReadonlySet<string>): Promise<ShortListRow[]> {
  const { data, error } = await forFamily(family).select("jobs", "id,lesson:deck_card->>title,short:payload->short")
    .eq("type", "presentation.deck").eq("deck_card->youtube->>state", "ready").eq("deck_card->>digest", "false")
    .returns<{ id: string; lesson: string | null; short: DeckShort | null }[]>();
  if (error) throw new Error("Не вдалося прочитати шортси.");
  return (data ?? []).flatMap(row => row.short && typeof row.short === "object" && row.short.state
    ? [{ id: row.id, lesson: (row.lesson ?? "Урок").trim(), adult: adultIds.has(row.id), short: row.short }] : []);
}
