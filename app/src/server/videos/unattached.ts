import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { saveVideoLesson } from "@/server/lessons/videoLessons";

/**
 * D-170: a file can reach storage while its record is never saved (on 2026-12-08 the production
 * table refused a second video to one topic). Such files are listed in the parent's «Відеотека»
 * so they can be attached without rendering and uploading the video again, or deleted.
 * Nothing is attached automatically: an old file left after a replacement looks the same.
 */
export interface UnattachedVideo { path: string; topicId: string; topicTitle: string; subjectName: string; sizeBytes: number; createdAt: string }

const TOPIC_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-[0-9a-f-]{36}\.(mp4|webm|mov)$/i;

async function knownPaths(familyId: string): Promise<Set<string>> {
  const scope = forFamily(familyId);
  const [lessons, jobs] = await Promise.all([
    scope.select("video_lessons", "storage_path").limit(5000).returns<{ storage_path: string }[]>(),
    scope.select("jobs", "path:payload->>storagePath").in("type", ["video.subject", "video.topic"]).limit(5000).returns<{ path: string | null }[]>(),
  ]);
  if (lessons.error || jobs.error) throw new Error("Не вдалося перевірити відеофайли.");
  return new Set([...(lessons.data ?? []).map(row => row.storage_path), ...(jobs.data ?? []).flatMap(row => row.path ? [row.path] : [])]);
}

export async function listUnattachedVideos(familyId: string): Promise<UnattachedVideo[]> {
  const scope = forFamily(familyId);
  const { data: files, error } = await scope.client.storage.from("video_lessons").list(familyId, { limit: 1000, sortBy: { column: "created_at", order: "desc" } });
  if (error) throw new Error("Не вдалося прочитати сховище відео.");
  const known = await knownPaths(familyId);
  const loose = (files ?? []).flatMap(file => {
    const match = TOPIC_FILE.exec(file.name);
    const path = `${familyId}/${file.name}`;
    if (!match || known.has(path)) return [];
    const size = (file.metadata as { size?: number } | null)?.size ?? 0;
    return size > 0 ? [{ path, topicId: match[1]!.toLowerCase(), sizeBytes: size, createdAt: file.created_at ?? "" }] : [];
  });
  if (!loose.length) return [];
  const { data: topics } = await scope.select("topics", "id,title,subjects(name_uk)").in("id", [...new Set(loose.map(file => file.topicId))])
    .returns<{ id: string; title: string; subjects: { name_uk: string } | { name_uk: string }[] | null }[]>();
  const topicOf = new Map((topics ?? []).map(topic => [topic.id, topic]));
  return loose.flatMap(file => {
    const topic = topicOf.get(file.topicId);
    if (!topic) return [];
    const subject = Array.isArray(topic.subjects) ? topic.subjects[0] : topic.subjects;
    return [{ ...file, topicTitle: topic.title, subjectName: subject?.name_uk ?? "" }];
  });
}

/** Attaches one loose file to the topic its name carries; refuses anything that is not loose. */
export async function attachUnattachedVideo(familyId: string, path: string): Promise<{ subjectId: string }> {
  const file = (await listUnattachedVideos(familyId)).find(item => item.path === path);
  if (!file) throw new Error("Цей файл уже прикріплено або його немає.");
  const scope = forFamily(familyId);
  const { data: topic } = await scope.select("topics", "id,subject_id").eq("id", file.topicId).maybeSingle<{ id: string; subject_id: string }>();
  if (!topic) throw new Error("Урок цього відео вже не існує.");
  const { data: info } = await scope.client.storage.from("video_lessons").info(path);
  const mime = info?.contentType && ["video/mp4", "video/webm", "video/quicktime"].includes(info.contentType) ? info.contentType : "video/mp4";
  await saveVideoLesson(familyId, topic.id, topic.subject_id, path, mime, info?.size ?? file.sizeBytes);
  return { subjectId: topic.subject_id };
}

export async function deleteUnattachedVideo(familyId: string, path: string) {
  const file = (await listUnattachedVideos(familyId)).find(item => item.path === path);
  if (!file) throw new Error("Цей файл уже прикріплено або його немає.");
  const { error } = await forFamily(familyId).client.storage.from("video_lessons").remove([path]);
  if (error) throw new Error("Не вдалося видалити файл.");
}
