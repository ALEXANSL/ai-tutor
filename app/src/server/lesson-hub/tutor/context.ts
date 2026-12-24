import "server-only";
import { z } from "zod";
import { deckTargetSchema } from "@/lib/lesson-hub/contracts";
import { accessibleDeck } from "@/server/decks/access";
import { currentLessonTopic } from "@/server/studio/links";
import { deckContent } from "../versions";
import type { VoiceActor } from "@/server/voice/service";

const version = z.string().regex(/^[a-f0-9]{64}$/);
export const locationSchema = z.strictObject({ target: deckTargetSchema, contentVersion: version });
const turn = locationSchema.extend({ turnId: z.uuid() });

/** Server-only history selector. Topic chats predate the hub. Never fall back to
 * a general chat if the deck has no topic. Recheck access before each read/turn. */
export type TutorThread = { familyId: string; childProfileId: string; subjectId: string } & (
  | { kind: "subject_topic"; topicId: string }
  | { kind: "deck"; deckId: string; title: string }
);

/** Shared by text and voice. Pass the selector envelope separately from the
 * child's question/transcript. Only stepContext belongs in the model prompt.
 * The persistence layer must claim (family, child, turnId) before any provider call. */
export async function resolveTutorTurn(raw: unknown) {
  const input = turn.safeParse(raw);
  if (!input.success) return null;
  const { target, turnId } = input.data;
  const result = await resolveDeckLocation({ target, contentVersion: input.data.contentVersion });
  if (result?.status !== "ok") return result;
  return { ...result, turnId: turnId.toLowerCase() };
}

/** `cached`: only for the repeated checks inside one turn whose first check was fresh. The lesson record is
 * large; sign-in and the family are still checked every time, unpublishing takes effect within a minute. */
export async function resolveDeckLocation(raw: unknown, actor?: VoiceActor, opts: { cached?: boolean } = {}) {
  const input = locationSchema.safeParse(raw);
  if (!input.success) return null;
  const { target } = input.data;
  const deckId = target.deckId.toLowerCase();
  const access = await accessibleDeck(deckId, false, ...(opts.cached ? [{ cached: true }] : []));
  if (!access) return null;
  const { familyId, deck, appUserId } = access;
  if (deckContent(deck.slides).contentVersion !== input.data.contentVersion) {
    return { status: "content_changed" as const };
  }
  const slide = deck.slides[target.slide];
  if (!slide?.narration.trim()) return null;

  if (actor && actor.familyId !== familyId) return null;
  const { child } = actor ?? await (await import("@/server/voice/service")).voiceActor(familyId);
  const base = { familyId, childProfileId: child.id, subjectId: deck.subjectId };
  const thread: TutorThread = deck.topicId
    ? { ...base, kind: "subject_topic", topicId: await currentLessonTopic(familyId, deck.subjectId, deck.topicId) }
    : { ...base, kind: "deck", deckId, title: deck.title };

  // Do not serialize the deck, its author notes, generation plan, quiz or homework.
  const stepContext = JSON.stringify({
    title: deck.title.slice(0, 300),
    slide: target.slide + 1,
    slideCount: deck.slides.length,
    imageNotice: "Зображення цьому діалогу не передано. Не вигадуй деталей ілюстрацій.",
    ...(deck.slides.length > 128 ? { inventoryNotice: "Перелік неповний" } : {}),
    slides: deck.slides.slice(0, 128).map((_, index) => ({
      number: index + 1,
      heading: deck.generated?.plan?.slides[index]?.heading?.slice(0, 100) ?? "",
    })),
    narration: slide.narration.length > 6000 ? slide.narration.slice(0, 6000) + "… [фрагмент скорочено]" : slide.narration,
  });
  return {
    status: "ok" as const,
    owner: { familyId, appUserId, deckId },
    thread, stepContext,
    target: { ...target, deckId },
  };
}
