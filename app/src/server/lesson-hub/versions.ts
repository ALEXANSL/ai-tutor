import "server-only";
import type { HubStorage } from "@/lib/lesson-hub/contracts";
import type { DeckSlide } from "@/lib/narrated-deck";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import { audioHash } from "@/server/audiobooks/text";

/** A job revision may change on a retry or export. Only a change to the ordered
 * narration invalidates the position. A changed mission resets its own summary. */
export function hubStorage(familyId: string, appUserId: string, deckId: string,
  slides: readonly Pick<DeckSlide, "narration">[], questions: readonly CourseV2QuestionView[]): HubStorage {
  const contentVersion = audioHash(JSON.stringify(slides.map(s => audioHash(s.narration))));
  const quizRevision = audioHash(JSON.stringify(questions.map(q =>
    [q.id, q.displayMd, q.narration, q.options.map(o => [o.id, o.displayMd])])));
  const progressKey = audioHash(JSON.stringify(["hub-v1", familyId, appUserId, deckId, contentVersion]));
  return { contentVersion, quizRevision, progressKey };
}
