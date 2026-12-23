import type { HubView } from "../lesson-hub";
import { isAdultDeck, isNewsDeck, type NarratedDeck } from "../narrated-deck";

/** Apply in addition to family, subject and topic checks. Parent preview is separate. */
export function isChildPublication(deck: NarratedDeck) {
  return deck.published && deck.state === "ready" && !deck.digest && !isAdultDeck(deck) && !isNewsDeck(deck);
}

/** D-251: all available activities are optional, including homework. */
export function hubAvailability(data: { mission: readonly unknown[]; dialogue: object | null; homework: object | null }): Record<HubView, boolean> {
  return { lesson: true, mission: data.mission.length > 0, chat: !!data.dialogue, homework: !!data.homework };
}
