import type { HubView } from "../lesson-hub";
import type { HubVersions } from "./contracts";
import { isAdultDeck, isNewsDeck, type NarratedDeck } from "../narrated-deck";

/** Apply in addition to family, subject and topic checks. Parent preview is separate. */
export function isChildPublication(deck: NarratedDeck) {
  return deck.published && deck.state === "ready" && !deck.digest && !isAdultDeck(deck) && !isNewsDeck(deck);
}

/** D-251: all available activities are optional, including homework. */
export function hubAvailability(data: { questions: readonly unknown[]; dialogue: object | null; homework: object | null }): Record<HubView, boolean> {
  return { lesson: true, mission: data.questions.length > 0, chat: !!data.dialogue, homework: !!data.homework };
}

/** Compare against fresh server state after checking access. No write on conflict. */
export function checkHubRevision(current: HubVersions & { revision: number }, input: {
  contentVersion: string; expectedRevision: number; quizRevision?: string;
}) {
  if (current.contentVersion !== input.contentVersion) return "content_changed";
  if (input.quizRevision !== undefined && current.quizRevision !== input.quizRevision) return "questions_changed";
  return current.revision === input.expectedRevision ? "ok" : "revision_conflict";
}
