import "server-only";
import { createHmac } from "node:crypto";
import type { HubStorage } from "@/lib/lesson-hub/contracts";
import { segmentIds } from "@/lib/lesson-hub/coverage";
import type { DeckSlide } from "@/lib/narrated-deck";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import { audioHash } from "@/server/audiobooks/text";
import { requireServiceRoleKey } from "@/server/env";
import { createServiceClient } from "@/server/supabase/clients";

/** Changes when a re-import corrects only the right answers. Keyed: a plain hash of a few option
 * ids could be guessed in the browser. Null when the keys cannot be read.
 * The questions must already belong to the viewer's family. */
export async function questionKeyRevision(questions: readonly { id: string }[]): Promise<string | null> {
  if (!questions.length) return "";
  const { data, error } = await createServiceClient().from("course_v2_question_keys").select("question_id,correct_option_id")
    .in("question_id", questions.map(q => q.id)).returns<{ question_id: string; correct_option_id: string }[]>();
  if (error) return null;
  const keys = new Map((data ?? []).map(row => [row.question_id, row.correct_option_id]));
  return createHmac("sha256", requireServiceRoleKey())
    .update(JSON.stringify(["hub-keys-v1", questions.map(q => [q.id, keys.get(q.id) ?? null])])).digest("hex");
}

/** The version of the ordered narration and the ids of its slides. */
export function deckContent(slides: readonly Pick<DeckSlide, "narration">[]) {
  const hashes = slides.map(s => audioHash(s.narration));
  return { contentVersion: audioHash(JSON.stringify(hashes)), segmentIds: segmentIds(hashes) };
}

/** A job revision may change on a retry or export. Only a change to the ordered
 * narration invalidates the position. A changed mission resets its own summary. */
export function hubStorage(familyId: string, appUserId: string, deckId: string,
  slides: readonly Pick<DeckSlide, "narration">[], questions: readonly CourseV2QuestionView[], keyRevision: string): HubStorage {
  const { contentVersion } = deckContent(slides);
  const quizRevision = audioHash(JSON.stringify([keyRevision, questions.map(q =>
    [q.id, q.displayMd, q.narration, q.options.map(o => [o.id, o.displayMd])])]));
  const progressKey = audioHash(JSON.stringify(["hub-v1", familyId, appUserId, deckId, contentVersion]));
  return { contentVersion, quizRevision, progressKey };
}
