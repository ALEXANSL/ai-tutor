import { Suspense } from "react";
import { MathHandbook, type HandbookLesson } from "@/components/handbook/MathHandbook";
import { schoolToday } from "@/lib/eschool";
import { schoolEntrySubjects } from "@/lib/eschool-subject-match";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import { handbookMatches, handbookStatuses } from "@/lib/math-handbook";
import { requireChild } from "@/server/auth/guards";
import { listDecks } from "@/server/decks/store";
import { listSchoolEntries } from "@/server/eschool/store";
import { findMathSubject } from "@/server/subjects/math";
import { getSubjectDetail } from "@/server/subjects/queries";

export const metadata = { title: "Довідник з математики" };

const LESSONS_PER_CARD = 3;

/** D-258: short maths cards, marked by what the class has already studied and linked to our lessons. */
export default async function MathHandbookPage() {
  const { ctx, profile } = await requireChild();
  const subject = await findMathSubject(ctx.familyId).catch(() => null);
  const [detail, decks, diary] = await Promise.all([
    subject ? getSubjectDetail(ctx.familyId, subject.id).catch(() => null) : null,
    subject ? listDecks(ctx.familyId, subject.id).catch(() => []) : [],
    listSchoolEntries(ctx.familyId, profile.id).catch(() => null),
  ]);
  const entries = subject ? (diary?.entries ?? []).map(item => item.entry).filter(entry => schoolEntrySubjects(entry, [subject]).length > 0) : [];
  const lessons: Record<string, HandbookLesson[]> = {};
  const add = (title: string, lesson: HandbookLesson) => {
    for (const card of handbookMatches(title)) {
      const list = (lessons[card.id] ??= []);
      if (list.length < LESSONS_PER_CARD && !list.some(item => item.href === lesson.href)) list.push(lesson);
    }
  };
  for (const deck of decks) add(deck.title, { href: `/presentations/${deck.id}`, title: deck.title, kind: "deck" });
  for (const topic of detail?.topics ?? []) {
    const href = importedLessonHref(topic);
    if (href) add(topic.title, { href, title: topic.title, kind: "text" });
  }
  return (
    <Suspense>
      <MathHandbook statuses={handbookStatuses(entries, schoolToday())} lessons={lessons} back={subject ? { href: `/subject/${subject.id}`, label: "← До математики" } : { href: "/today", label: "← На головну" }} />
    </Suspense>
  );
}
