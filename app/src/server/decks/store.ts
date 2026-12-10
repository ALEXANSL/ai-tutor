import "server-only";
import { z } from "zod";
import { forFamily } from "@/server/db/family-scope";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { ttlCache } from "@/server/cache/ttl";

export const DECK_TYPE = "presentation.deck";
export const WORK_TYPE = "presentation.prepare";
export const pptxPath = (family: string, id: string) => `${family}/presentations/${id}/lesson.pptx`;
export const pdfPath = (family: string, id: string) => `${family}/presentations/${id}/slides.pdf`;

export async function getDeck(family: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) return undefined;
  const { data, error } = await forFamily(family).select("jobs", "payload").eq("id", id).eq("type", DECK_TYPE).maybeSingle<{ payload: NarratedDeck }>();
  if (error) throw new Error("Не вдалося отримати презентацію.");
  return data?.payload;
}

export async function updateDeck(family: string, id: string, deck: NarratedDeck, patch: Partial<NarratedDeck>) {
  const next = { ...deck, ...patch, revision: deck.revision + 1 };
  const result = await forFamily(family).update("jobs", { payload: next }).eq("type", DECK_TYPE).eq("id", id)
    .eq("payload->>revision", String(deck.revision)).select("id").single();
  if (result.error) throw new Error("Презентацію вже оновлено. Онови сторінку.");
  return next;
}

export async function listStudioDeckVideos(family: string) {
  const { data, error } = await forFamily(family).select("jobs", "id,subjectId:payload->>subjectId,title:payload->>title,state:payload->>state,video:payload->video->>state,rendered:payload->video->>rendered,"
    + "videoAt:payload->video->>at,published:payload->>published,youtube:payload->youtube->>state,youtubeVideo:payload->youtube->>videoId,youtubeVideoAt:payload->youtube->>videoAt,youtubeError:payload->youtube->>error,digestTitle:payload->digest->>title")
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
  let query = forFamily(family).select("jobs", "id,topicId:payload->>topicId,title:payload->>title,state:payload->>state,published:payload->>published").eq("type", DECK_TYPE);
  // D-182: the child never sees a «Від автора» video (it is for the YouTube channel only).
  if (publishedSubject) query = query.eq("payload->>published", "true").eq("payload->>state", "ready").eq("payload->>subjectId", publishedSubject).is("payload->digest", null);
  if (topicId) query = query.eq("payload->>topicId", topicId);
  const { data, error } = await query.order("created_at", { ascending: false }).returns<DeckListRow[]>();
  if (error) throw new Error("Не вдалося отримати список презентацій.");
  return data ?? [];
}
