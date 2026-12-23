import { notFound } from "next/navigation";
import { LessonHub } from "@/components/lesson-hub/LessonHub";
import { accessibleDeck } from "@/server/decks/access";
import { readResumePoint } from "@/server/lesson-hub/playback";
import { deckContent, hubStorage, questionKeyRevision } from "@/server/lesson-hub/versions";
import { loadLessonHub } from "@/server/lesson-hub/load";
import { getSubjectDetail } from "@/server/subjects/queries";

export const maxDuration = 300;

export default async function PublishedDeckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await accessibleDeck(id, false);
  if (!result) notFound();
  const { deck, familyId } = result;
  const content = deckContent(deck.slides);
  const [loaded, subject, resume] = await Promise.all([loadLessonHub(familyId, id, deck), getSubjectDetail(familyId, deck.subjectId).catch(() => null),
    readResumePoint({ familyId, appUserId: result.appUserId, deckId: id }, content.contentVersion, content.segmentIds)]);
  const plan = deck.generated?.plan?.slides;
  const keyRevision = await questionKeyRevision(loaded.questions).catch(() => null);
  // Without its keys no answer can be checked, so the mission is not offered this time.
  const data = keyRevision === null ? { ...loaded, questions: [] } : loaded;
  const storage = hubStorage(familyId, result.appUserId, id, deck.slides, data.questions, keyRevision ?? "");
  return <LessonHub key={storage.progressKey + storage.quizRevision} storage={storage} id={id} version={deck.revision} title={deck.title} subject={{ id: deck.subjectId, name: subject?.name ?? "" }} data={data} resume={resume}
    slides={deck.slides.map((slide, index) => ({ narration: slide.narration, heading: plan?.[index]?.heading?.trim() || null }))} />;
}
