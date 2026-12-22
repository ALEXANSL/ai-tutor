import "server-only";
import { homeworkHref } from "@/lib/homework";
import { hubHomework, type HubHomework } from "@/lib/lesson-hub";
import { isAdultDeck, isNewsDeck, type NarratedDeck } from "@/lib/narrated-deck";
import type { VoiceTarget } from "@/lib/voice";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import { deckLessonOptions } from "@/server/decks/placement";
import { listSchoolEntries } from "@/server/eschool/store";
import { voiceActor } from "@/server/voice/service";
import { lessonLinkFromHref } from "./target";

export interface LessonHubData {
  lesson: { href: string; title: string } | null;
  questions: CourseV2QuestionView[];
  dialogue: { target: VoiceTarget; subjectId: string; topicId: string } | null;
  homework: { ownHref: string; items: HubHomework[] } | null;
}

/** Everything around the presentation is optional: whatever cannot be loaded is simply not offered, the lesson itself always opens. */
export async function loadLessonHub(familyId: string, id: string, deck: NarratedDeck): Promise<LessonHubData> {
  const empty: LessonHubData = { lesson: null, questions: [], dialogue: null, homework: null };
  if (!deck.topicId || isAdultDeck(deck) || isNewsDeck(deck)) return empty;
  try {
    const option = (await deckLessonOptions(familyId, deck.subjectId)).find(topic => topic.id === deck.topicId);
    if (!option) return empty;
    const lesson = { href: option.href, title: option.title };
    const link = await lessonLinkFromHref(familyId, option.href);
    if (!link || link.subjectId !== deck.subjectId) return { ...empty, lesson };
    if (!link.topicId) return { ...empty, lesson, questions: link.questions };
    const ownHref = `${homeworkHref(link.target)}&deck=${id}`;
    const items = await voiceActor(familyId)
      .then(actor => listSchoolEntries(familyId, actor.child.id))
      .then(({ entries }) => hubHomework(entries, deck.subjectId, ownHref))
      .catch(() => []);
    return { lesson, questions: link.questions, dialogue: { target: link.target, subjectId: link.subjectId, topicId: link.topicId }, homework: { ownHref, items } };
  } catch (error) {
    console.error("lesson hub extras unavailable", error instanceof Error ? error.message : "unknown");
    return empty;
  }
}
