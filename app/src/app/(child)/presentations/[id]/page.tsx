import { notFound } from "next/navigation";
import { LessonHub } from "@/components/lesson-hub/LessonHub";
import { accessibleDeck } from "@/server/decks/access";
import { getHub } from "@/server/lesson-hub/hub";

export const maxDuration = 300;

export default async function PublishedDeckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await accessibleDeck(id, false);
  if (!result) notFound();
  const hub = await getHub({ ...result, id });
  return <LessonHub key={hub.storage.progressKey + hub.storage.quizRevision} {...hub} />;
}
