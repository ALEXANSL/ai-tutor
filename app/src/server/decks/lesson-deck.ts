import "server-only";
import { universalTitle } from "@/lib/universal-lesson";
import { documentId } from "@/server/audiobooks/store";
import { forFamily } from "@/server/db/family-scope";
import { enqueueJob } from "@/server/jobs/runner";
import { kickDeck } from "./kick";
import { DECK_TYPE, WORK_TYPE, getDeck, updateDeck } from "./store";
import { isMathSubject } from "@/lib/math-deck";
import type { DeckCourse, MathDeckInfo, NarratedDeck } from "@/lib/narrated-deck";

export async function scheduleDeck(family: string, id: string) {
  await enqueueJob(family, WORK_TYPE, { deckId: id }, { dedupeKey: `${WORK_TYPE}:${id}`, maxAttempts: 2 });
  await kickDeck(family, id);
}

export interface LessonDeckRequest { key: unknown[]; subjectId: string; topicId: string | null; title: string; href: string; wishes: string; source?: string; standaloneCourse?: boolean; math?: MathDeckInfo; course?: DeckCourse; /** D-220: the course's own narration voice. */ voiceId?: string }

/** Queue a narrated presentation generated from an existing lesson. The id is
 * derived from `key`, so repeating the same request never pays twice. */
export async function queueLessonDeck(family: string, request: LessonDeckRequest) {
  const id = documentId(JSON.stringify(request.key));
  // D-159: every maths lesson deck is at least a theory module (formulas on a notebook board).
  if (!request.math && !request.course?.audience) {
    const subject = await forFamily(family).select("subjects", "name_uk").eq("id", request.subjectId).maybeSingle<{ name_uk: string }>().then(r => r.data?.name_uk ?? "", () => "");
    if (isMathSubject(subject)) request = { ...request, math: { format: "theory" } };
  }
  const deck: NarratedDeck = { title: universalTitle(request.title), topicId: request.topicId, subjectId: request.subjectId, driveId: "", generated: { href: request.href, wishes: request.wishes.trim(), ...(request.source ? { source: request.source } : {}), ...(request.standaloneCourse ? { standaloneCourse: true } : {}), ...(request.math ? { math: request.math } : {}), ...(request.course ? { course: request.course } : {}) }, state: "processing", revision: 0, slides: [], published: false, error: "", ...(request.voiceId ? { voiceId: request.voiceId } : {}) };
  const result = await forFamily(family).insert("jobs", { id, type: DECK_TYPE, status: "done", payload: deck });
  if (result.error && result.error.code !== "23505") throw new Error("Не вдалося зберегти презентацію.");
  let existing = result.error ? await getDeck(family, id) : null;
  // D-144: a deck prepared from a draft Studio lesson gets its lesson once the parent publishes it.
  // The deck may be mid-step, so a lost revision race is re-read and retried.
  for (let attempt = 0; existing && request.topicId && existing.topicId !== request.topicId; attempt++) {
    try { existing = await updateDeck(family, id, existing, { topicId: request.topicId, subjectId: request.subjectId, ...(existing.generated ? { generated: { ...existing.generated, href: request.href } } : {}) }); }
    catch (error) { if (attempt >= 4) throw error; existing = await getDeck(family, id); }
  }
  if (!result.error || existing?.state === "processing") await scheduleDeck(family, id);
  return id;
}

/** D-134: the lesson-deck key for a lesson published by a Studio project. */
export const studioDeckKey = (family: string, projectId: string, index: number) => ["studio-deck", family, projectId, index];
export const studioDeckId = (family: string, projectId: string, index: number) => documentId(JSON.stringify(studioDeckKey(family, projectId, index)));
