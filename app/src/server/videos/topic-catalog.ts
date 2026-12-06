import "server-only";
import { listSubjects } from "@/server/books/queries";
import { getSubjectDetail } from "@/server/subjects/queries";
import { importedLessonHref } from "@/lib/imported-lesson-link";
import { listVideoLibrary } from "@/server/lessons/videoLessons";
import { lessonDeckStates } from "@/server/decks/placement";
import { listVideoDraftTopics } from "@/server/video-script/service";
import { VIDEO_PRIORITY, type VideoTopicRow } from "@/lib/video-catalog";

/** Every ready lesson with what video it has: real uploaded videos, a saved Pictory prompt and
 * the presentation. Read-only: no model calls, nothing is spent. */
export async function videoTopicCatalog(familyId: string): Promise<VideoTopicRow[]> {
  const [subjects, videos] = await Promise.all([listSubjects(familyId), listVideoLibrary(familyId).catch(() => [])]);
  const counts = new Map<string, number>();
  for (const video of videos) counts.set(video.topicId, (counts.get(video.topicId) ?? 0) + 1);
  const perSubject = await Promise.all(subjects.map(async subject => {
    const [detail, prompts, decks] = await Promise.all([
      getSubjectDetail(familyId, subject.id).catch(() => null),
      listVideoDraftTopics(familyId, subject.id).catch(() => new Set<string>()),
      lessonDeckStates(familyId, subject.id).catch(() => ({} as Record<string, { label: string }>)),
    ]);
    return (detail?.topics ?? []).filter(topic => importedLessonHref(topic)).map(topic => ({
      subjectId: subject.id, subject: subject.name, topicId: topic.id, title: topic.title, priority: VIDEO_PRIORITY.test(subject.name),
      videos: counts.get(topic.id) ?? 0, prompt: prompts.has(topic.id), deck: decks[topic.id]?.label ?? null,
    }));
  }));
  return perSubject.flat();
}
