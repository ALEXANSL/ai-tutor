import "server-only";
import type { HandbookLesson } from "@/components/handbook/Handbook";
import { schoolToday, type SchoolEntry } from "@/lib/eschool";
import { schoolEntrySubjects } from "@/lib/eschool-subject-match";
import type { HandbookStatus } from "@/lib/handbook";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import { listDecks } from "@/server/decks/store";
import { listSchoolEntries } from "@/server/eschool/store";
import { getSubjectDetail } from "@/server/subjects/queries";

const LESSONS_PER_CARD = 3;
type Subject = { id: string; name: string } | null;
type Statuses = (entries: readonly SchoolEntry[], today: string) => Record<string, HandbookStatus> | null;

/** Which cards the class has studied, is studying now or has ahead, from the child's diary. */
export async function loadStatuses(familyId: string, childId: string, subject: Subject, statuses: Statuses) {
  const diary = subject ? await listSchoolEntries(familyId, childId).catch(() => null) : null;
  return statuses((diary?.entries ?? []).map(item => item.entry).filter(entry => schoolEntrySubjects(entry, [subject!]).length > 0), schoolToday());
}

/** Our own lessons on each card's topic. */
export async function loadCardLessons(familyId: string, subject: Subject, match: (title: string) => { id: string }[]) {
  const [detail, decks] = subject ? await Promise.all([getSubjectDetail(familyId, subject.id).catch(() => null), listDecks(familyId, subject.id).catch(() => [])]) : [null, []];
  const lessons: Record<string, HandbookLesson[]> = {};
  const add = (title: string, lesson: HandbookLesson) => {
    for (const card of match(title)) {
      const list = (lessons[card.id] ??= []);
      if (list.length < LESSONS_PER_CARD && !list.some(item => item.href === lesson.href)) list.push(lesson);
    }
  };
  for (const deck of decks) add(deck.title, { href: `/presentations/${deck.id}`, title: deck.title, kind: "deck" });
  for (const topic of detail?.topics ?? []) {
    const href = importedLessonHref(topic);
    if (href) add(topic.title, { href, title: topic.title, kind: "text" });
  }
  return lessons;
}
