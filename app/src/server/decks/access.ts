import "server-only";
import { requireLessonAccess, requireParentAccess } from "@/server/auth/guards";
import { getSubjectDetail } from "@/server/subjects/queries";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import { ttlCache } from "@/server/cache/ttl";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { isChildPublication } from "@/lib/lesson-hub/policy";
import { getDeck } from "./store";

async function childDeck(familyId: string, id: string): Promise<NarratedDeck | null> {
  const deck = await getDeck(familyId, id);
  if (!deck) return null;
  // D-182: a «Від автора» video is for YouTube only, never for the child.
  if (!isChildPublication(deck)) return null;
  const subject = await getSubjectDetail(familyId, deck.subjectId);
  if (!subject?.childVisible) return null;
  if (deck.topicId && !subject.topics.some(t => t.id === deck.topicId && importedLessonHref(t))) return null;
  return deck;
}

/** D-174: one lesson's slides, audio and video links reuse one lookup for a minute (per server). */
const childDecks = ttlCache<NarratedDeck | null>(60_000);

/**
 * `cached` (asset links only): a child playing a lesson asks for every slide's audio; without it each
 * request re-read the whole lesson record and its subject. Unpublishing takes effect within a minute.
 * Sign-in is still checked on every request.
 */
export async function accessibleDeck(id: string, preview: boolean, opts: { cached?: boolean } = {}) {
  const { familyId, ctx } = preview ? await requireParentAccess() : await requireLessonAccess();
  if (preview) {
    const deck = await getDeck(familyId, id);
    return deck ? { familyId, deck, appUserId: ctx.appUserId, role: ctx.role } : null;
  }
  const deck = opts.cached ? await childDecks.get(`${familyId}:${id}`, () => childDeck(familyId, id)) : await childDeck(familyId, id);
  return deck ? { familyId, deck, appUserId: ctx.appUserId, role: ctx.role } : null;
}
