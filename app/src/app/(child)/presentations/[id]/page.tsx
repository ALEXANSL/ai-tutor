import { notFound } from "next/navigation";
import { LessonHub } from "@/components/lesson-hub/LessonHub";
import { accessibleDeck } from "@/server/decks/access";
import { loadLessonHub } from "@/server/lesson-hub/load";
import { getSubjectDetail } from "@/server/subjects/queries";

export const maxDuration = 300;

export default async function PublishedDeckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await accessibleDeck(id, false);
  if (!result) notFound();
  const { deck, familyId } = result;
  const [data, subject] = await Promise.all([loadLessonHub(familyId, id, deck), getSubjectDetail(familyId, deck.subjectId).catch(() => null)]);
  const plan = deck.generated?.plan?.slides;
  return <LessonHub id={id} version={deck.revision} title={deck.title} subject={{ id: deck.subjectId, name: subject?.name ?? "" }} data={data}
    slides={deck.slides.map((slide, index) => ({ narration: slide.narration, heading: plan?.[index]?.heading?.trim() || null }))} />;
}
