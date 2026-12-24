import "server-only";
import { z } from "zod";
import { forFamily } from "@/server/db/family-scope";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { ttlCache } from "@/server/cache/ttl";

export const DECK_TYPE = "presentation.deck";
export const WORK_TYPE = "presentation.prepare";

/**
 * D-191: `jobs.deck_card` — a small summary of a deck that Postgres recomputes on every write of the
 * row (migration 20261213100000). Lists read it instead of the 100–230 KB payload, which every
 * `payload->>field` had to unpack again (Supabase Disk IO warning, 2026-12-13).
 */
export type DeckCard = {
  title: string; state: NarratedDeck["state"]; error: string | null; published: boolean | null; subjectId: string | null; topicId: string | null;
  digest: boolean; digestTitle: string | null; slides: number | null; cover: string | null; cover4: string | null;
  video: { state: string | null; rendered: number | null; at: string | null };
  youtube: { state: string | null; videoId: string | null; videoAt: string | null; error: string | null; verdict: string | null };
};
export const pptxPath = (family: string, id: string) => `${family}/presentations/${id}/lesson.pptx`;
export const pdfPath = (family: string, id: string) => `${family}/presentations/${id}/slides.pdf`;

export async function getDeck(family: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) return undefined;
  const { data, error } = await forFamily(family).select("jobs", "payload").eq("id", id).eq("type", DECK_TYPE).maybeSingle<{ payload: NarratedDeck }>();
  if (error) throw new Error("Не вдалося отримати презентацію.");
  return data?.payload;
}

/** When the lesson record last changed; the database moves it on every write. `null`: no such lesson. */
export async function getDeckStamp(family: string, id: string): Promise<string | null> {
  if (!z.string().uuid().safeParse(id).success) return null;
  const { data, error } = await forFamily(family).select("jobs", "updated_at").eq("id", id).eq("type", DECK_TYPE).maybeSingle<{ updated_at: string }>();
  if (error) throw new Error("Не вдалося отримати презентацію.");
  return data?.updated_at ?? null;
}

export async function updateDeck(family: string, id: string, deck: NarratedDeck, patch: Partial<NarratedDeck>) {
  const next = { ...deck, ...patch, revision: deck.revision + 1 };
  const result = await forFamily(family).update("jobs", { payload: next }).eq("type", DECK_TYPE).eq("id", id)
    .eq("payload->>revision", String(deck.revision)).select("id").single();
  if (result.error) throw new Error("Презентацію вже оновлено. Онови сторінку.");
  return next;
}

export async function listStudioDeckVideos(family: string) {
  const { data, error } = await forFamily(family).select("jobs", "id,subjectId:deck_card->>subjectId,title:deck_card->>title,state:deck_card->>state,video:deck_card->video->>state,rendered:deck_card->video->>rendered,"
    + "videoAt:deck_card->video->>at,published:deck_card->>published,youtube:deck_card->youtube->>state,youtubeVideo:deck_card->youtube->>videoId,youtubeVideoAt:deck_card->youtube->>videoAt,youtubeError:deck_card->youtube->>error,digestTitle:deck_card->>digestTitle")
    .eq("type", DECK_TYPE).order("created_at", { ascending: false }).returns<{
      id: string; subjectId: string; title: string; state: NarratedDeck["state"];
      video: NonNullable<NarratedDeck["video"]>["state"] | null; rendered: string | null;
      videoAt?: string | null; published?: string | boolean | null; youtube?: NonNullable<NarratedDeck["youtube"]>["state"] | null;
      youtubeVideo?: string | null; youtubeVideoAt?: string | null; youtubeError?: string | null;
      /** D-162: set on a «Від автора» video, which is not a lesson. */
      digestTitle?: string | null;
    }[]>();
  if (error) throw new Error("Не вдалося отримати список відеоуроків.");
  return data ?? [];
}

type DeckListRow = { id: string; topicId: string | null; title: string; state: string; published: string };
/** D-174: the child's published-lesson lists, shared by every child page view for a minute (per server). */
const publishedLists = ttlCache<DeckListRow[]>(60_000);

export async function listDecks(family: string, publishedSubject?: string, topicId?: string) {
  if (publishedSubject) return publishedLists.get(`${family}:${publishedSubject}:${topicId ?? ""}`, () => readDecks(family, publishedSubject, topicId));
  return readDecks(family, publishedSubject, topicId);
}

async function readDecks(family: string, publishedSubject?: string, topicId?: string) {
  let query = forFamily(family).select("jobs", "id,topicId:deck_card->>topicId,title:deck_card->>title,state:deck_card->>state,published:deck_card->>published").eq("type", DECK_TYPE);
  // D-182: the child never sees a «Від автора» video (it is for the YouTube channel only).
  if (publishedSubject) query = query.eq("deck_card->>published", "true").eq("deck_card->>state", "ready").eq("deck_card->>subjectId", publishedSubject).eq("deck_card->>digest", "false");
  if (topicId) query = query.eq("deck_card->>topicId", topicId);
  const { data, error } = await query.order("created_at", { ascending: false }).returns<DeckListRow[]>();
  if (error) throw new Error("Не вдалося отримати список презентацій.");
  return data ?? [];
}
