import "server-only";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { textbookPages, topicOf } from "@/lib/textbook-pages";
import { forFamily } from "@/server/db/family-scope";
import { searchMaterials } from "@/server/search/search";
import { updateDeck } from "./store";
import { lessonSlideSource } from "./lesson-content";

type Generated = NonNullable<NarratedDeck["generated"]>;
interface Page { page: number | null; text: string }

/** Textbook text one lesson carries: a paragraph with its questions is 4–8 pages. */
const TEXTBOOK_CHARS = 26_000;

/** School lessons only: a course module has its author's material, and textbook problems already come from the book. */
const needsTextbook = (generated: Generated) => !generated.course && (!generated.math || generated.math.format === "theory");

async function findTextbook(family: string, deck: NarratedDeck): Promise<NonNullable<Generated["textbook"]> | null> {
  const wishes = deck.generated!.wishes, topic = topicOf(wishes) ?? deck.title;
  const { hits } = await searchMaterials(family, topic, { subjectId: deck.subjectId, kind: "textbook", limit: 12 });
  // The page numbers in the request are pages of the file, the same as in the index.
  const chosen = textbookPages(hits.flatMap(hit => hit.page ? [{ materialId: hit.materialId, title: hit.materialTitle ?? "", page: hit.page, snippet: hit.snippet }] : []), wishes);
  return chosen ? { materialId: chosen.materialId, title: chosen.title, pages: chosen.pages } : null;
}

/**
 * D-265 (Alex 2026-12-30: «уроки готуються на базі підручників»): the lesson's own pages of the school
 * textbook, found once and remembered on the deck. Before this the team saw only the lesson text that AI
 * had written from them. A failed search is not an answer: it is tried again at the next step.
 */
export async function withTextbook(family: string, id: string, deck: NarratedDeck): Promise<NarratedDeck> {
  const generated = deck.generated;
  if (!generated || generated.textbook !== undefined || !deck.subjectId || !needsTextbook(generated)) return deck;
  try { return await updateDeck(family, id, deck, { generated: { ...generated, textbook: await findTextbook(family, deck) } }); }
  catch (error) { console.warn(`deck ${id} textbook pages skipped: ${(error as Error).message}`); return deck; }
}

async function textbookText(family: string, textbook: Generated["textbook"]) {
  if (!textbook) return "";
  const { data } = await forFamily(family).select("chunks", "page, text").eq("material_id", textbook.materialId).in("page", textbook.pages).order("ordinal").returns<Page[]>();
  return (data ?? []).map(chunk => chunk.text.trim()).filter(Boolean).join("\n\n").slice(0, TEXTBOOK_CHARS);
}

/** Everything the lesson is made from: the textbook's own pages first, then the lesson text. */
export async function lessonMaterial(family: string, generated: Generated): Promise<string> {
  const lesson = generated.source ?? (generated.href ? await lessonSlideSource(family, generated.href) : "");
  const book = await textbookText(family, generated.textbook).catch(() => "");
  return book ? `Підручник, оригінальний текст сторінок цієї теми (перевага над конспектом уроку; сусідні теми на цих сторінках не бери; назву підручника й номери сторінок у уроці не згадуй):\n${book}\n\nКонспект уроку:\n${lesson}` : lesson;
}
