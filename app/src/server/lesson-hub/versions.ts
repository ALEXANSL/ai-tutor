import "server-only";
import { createHmac } from "node:crypto";
import type { HubStorage } from "@/lib/lesson-hub/contracts";
import { segmentIds } from "@/lib/lesson-hub/coverage";
import type { DeckSlide } from "@/lib/narrated-deck";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import { audioHash } from "@/server/audiobooks/text";
import { requireServiceRoleKey } from "@/server/env";

/** Changes with the questions and also when a re-import corrects only the right answers. Keyed: a plain
 * hash of a few option ids could be guessed in the browser. */
export function quizRevision(questions: readonly CourseV2QuestionView[], correctOptionId: (questionId: string) => string): string {
  const keys = createHmac("sha256", requireServiceRoleKey())
    .update(JSON.stringify(["hub-keys-v1", questions.map(q => [q.id, correctOptionId(q.id)])])).digest("hex");
  return audioHash(JSON.stringify([keys, questions.map(q => [q.id, q.displayMd, q.narration, q.options.map(o => [o.id, o.displayMd])])]));
}

/** The version of the ordered narration and the ids of its slides. */
export function deckContent(slides: readonly Pick<DeckSlide, "narration">[]) {
  const hashes = slides.map(s => audioHash(s.narration));
  return { contentVersion: audioHash(JSON.stringify(hashes)), segmentIds: segmentIds(hashes) };
}

/** A job revision may change on a retry or export. Only a change to the ordered
 * narration invalidates the position. A changed mission resets only itself. */
export function hubStorage(familyId: string, appUserId: string, deckId: string,
  slides: readonly Pick<DeckSlide, "narration">[], quiz: string): HubStorage {
  const { contentVersion } = deckContent(slides);
  const progressKey = audioHash(JSON.stringify(["hub-v1", familyId, appUserId, deckId, contentVersion]));
  const draftKey = audioHash(JSON.stringify(["hub-draft-v1", familyId, appUserId, deckId]));
  return { contentVersion, quizRevision: quiz, progressKey, draftKey };
}
