import "server-only";
import type { LessonHubProps } from "@/components/lesson-hub/LessonHub";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { getSubjectDetail } from "@/server/subjects/queries";
import { loadLessonHub, type LessonHubData } from "./load";
import { readResumePoint } from "./playback";
import { buildRound, missionSlots } from "./practice";
import { deckContent, hubStorage } from "./versions";

/** Way back without a release of new code: `CHILD_HUB=off` leaves the presentation alone, exactly the former page. */
export const hubEnabled = () => process.env.CHILD_HUB !== "off";
const ALONE: LessonHubData = { lesson: null, questions: [], dialogue: null, homework: null };

/** Child Hub T18: all that the lesson screen gets, in one place. Every part beside the presentation may be
 * missing and never blocks it. Questions, keys and texts of homework answers are not sent. */
export async function getHub({ familyId, appUserId, deck, id }: { familyId: string; appUserId: string; deck: NarratedDeck; id: string }): Promise<LessonHubProps> {
  const content = deckContent(deck.slides);
  const owner = { familyId, appUserId, deckId: id };
  const [{ questions, ...data }, subject, resume] = await Promise.all([
    hubEnabled() ? loadLessonHub(familyId, id, deck) : ALONE,
    getSubjectDetail(familyId, deck.subjectId).catch(() => null),
    readResumePoint(owner, content.contentVersion, content.segmentIds),
  ]);
  const plan = deck.generated?.plan?.slides;
  // Without its keys no answer can be checked, so the mission is not offered this time.
  const round = await buildRound(questions).catch(() => null);
  // Only the state of each question goes to the browser; the questions come one by one.
  const mission = round ? await missionSlots(owner, round).catch(() => round.slots.map(({ slotId }) => ({ slotId, status: "new" as const }))) : [];
  return {
    id, version: deck.revision, title: deck.title, subject: { id: deck.subjectId, name: subject?.name ?? "" },
    storage: hubStorage(familyId, appUserId, id, deck.slides, round?.quizRevision ?? ""), data, mission, resume,
    slides: deck.slides.map((slide, index) => ({ narration: slide.narration, heading: plan?.[index]?.heading?.trim() || null })),
  };
}
