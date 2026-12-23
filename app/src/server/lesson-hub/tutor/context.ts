import "server-only";
import { z } from "zod";
import { deckTargetSchema } from "@/lib/lesson-hub/contracts";
import { accessibleDeck } from "@/server/decks/access";
import { voiceActor } from "@/server/voice/service";

const turn = z.strictObject({ target: deckTargetSchema, turnId: z.uuid() });

/** Server-only history selector. Topic chats predate the hub. Never fall back to
 * a general chat if the deck has no topic. Recheck access before each read/turn. */
export type TutorThread = { familyId: string; childProfileId: string; subjectId: string } & (
  | { kind: "subject_topic"; topicId: string }
  | { kind: "deck"; deckId: string }
);

/** Shared by text and voice. Pass the selector envelope separately from the
 * child's question/transcript. Only stepContext belongs in the model prompt.
 * The persistence layer must claim (thread, turnId) before any provider call. */
export async function resolveTutorTurn(raw: unknown) {
  const input = turn.safeParse(raw);
  if (!input.success) return null;
  const { target, turnId } = input.data;
  const deckId = target.deckId.toLowerCase();
  const access = await accessibleDeck(deckId, false);
  if (!access) return null;
  const { familyId, deck, appUserId } = access;
  const slide = deck.slides[target.slide];
  if (!slide?.narration.trim()) return null;

  const { child } = await voiceActor(familyId);
  const base = { familyId, childProfileId: child.id, subjectId: deck.subjectId };
  const thread: TutorThread = deck.topicId
    ? { ...base, kind: "subject_topic", topicId: deck.topicId }
    : { ...base, kind: "deck", deckId };

  // Do not serialize the deck, its author notes, generation plan, quiz or homework.
  const stepContext = JSON.stringify({
    title: deck.title.slice(0, 300),
    slide: target.slide + 1,
    slideCount: deck.slides.length,
    slides: deck.slides.slice(0, 128).map((_, index) => ({
      number: index + 1,
      heading: deck.generated?.plan?.slides[index]?.heading?.slice(0, 100) ?? "",
    })),
    narration: slide.narration.slice(0, 6000),
  });
  return {
    owner: { familyId, appUserId, deckId },
    thread, turnId: turnId.toLowerCase(), stepContext,
    target: { ...target, deckId },
  };
}
