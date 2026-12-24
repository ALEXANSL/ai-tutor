import "server-only";
import { listHomeworkTitles } from "@/server/homework/store";
import { homeworkHref } from "@/lib/homework";
import { hubHomework, type HubHomework } from "@/lib/lesson-hub";
import { isChildPublication } from "@/lib/lesson-hub/policy";
import { isAdultDeck, isNewsDeck, type NarratedDeck } from "@/lib/narrated-deck";
import { deckChatAvailable } from "@/server/lessons/deckChat";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";
import { deckLessonOptions } from "@/server/decks/placement";
import { listSchoolEntries } from "@/server/eschool/store";
import { voiceActor } from "@/server/voice/service";
import { lessonLinkFromHref } from "./target";

export interface LessonHubData {
  lesson: { href: string; title: string } | null;
  questions: CourseV2QuestionView[];
  /** Offered or not; what it is about is decided on the server for every question. */
  dialogue: { about: "topic" | "deck" } | null;
  homework: { ownHref: string; items: HubHomework[];
    /** Her newest works for this lesson, by name. */
    works: { id: string; title: string; state: "running" | "ready" | "failed"; href: string }[] } | null;
  /** The parts beside the presentation exist or not is unknown: loading failed. */
  failed?: true;
}

async function deckLink(familyId: string, deck: NarratedDeck) {
  if (!deck.topicId || isAdultDeck(deck) || isNewsDeck(deck)) return null;
  const topics = await deckLessonOptions(familyId, deck.subjectId);
  const option = topics.find(topic => topic.id === deck.topicId);
  if (!option) return null;
  const link = await lessonLinkFromHref(familyId, option.href);
  return { option, topics, link: link?.subjectId === deck.subjectId ? link : null };
}

/** The ready questions of the presentation's topic, without their keys. Throws when they cannot be read. */
export async function deckQuestions(familyId: string, deck: NarratedDeck): Promise<CourseV2QuestionView[]> {
  return (await deckLink(familyId, deck))?.link?.questions ?? [];
}

/** Everything around the presentation is optional: whatever cannot be loaded is simply not offered, the lesson itself always opens. */
export async function loadLessonHub(familyId: string, id: string, deck: NarratedDeck): Promise<LessonHubData> {
  const empty: LessonHubData = { lesson: null, questions: [], dialogue: null, homework: null };
  try {
    // No textbook topic: no text lesson, questions or homework to link, but the slides themselves can be discussed.
    if (!deck.topicId && isChildPublication(deck)) {
      const talk = await voiceActor(familyId).then(actor => deckChatAvailable(familyId, actor.child.id, id)).catch(() => false);
      return talk ? { ...empty, dialogue: { about: "deck" } } : empty;
    }
    const found = await deckLink(familyId, deck);
    if (!found) return empty;
    const { option, topics, link } = found;
    const lesson = { href: option.href, title: option.title };
    if (!link) return { ...empty, lesson };
    if (!link.topicId) return { ...empty, lesson, questions: link.questions };
    const ownHref = `${homeworkHref(link.target)}&deck=${id}`;
    const child = voiceActor(familyId).then(actor => actor.child.id);
    const [items, works] = await Promise.all([
      child.then(childId => listSchoolEntries(familyId, childId)).then(({ entries }) => hubHomework(entries, deck.subjectId, ownHref, { topicId: option.id, topics })).catch(() => []),
      child.then(childId => listHomeworkTitles(familyId, childId, link.lessonKey)).then(rows => rows.map(row => ({ ...row, href: `${ownHref}&work=${row.id}` }))).catch(() => []),
    ]);
    return { lesson, questions: link.questions, dialogue: { about: "topic" }, homework: { ownHref, items, works } };
  } catch (error) {
    console.error("lesson hub extras unavailable", error instanceof Error ? error.message : "unknown");
    return { ...empty, failed: true };
  }
}
