import "server-only";
import { forFamily } from "@/server/db/family-scope";
import { SUBJECT_VIDEO_ROLES, type SubjectVideoRole } from "@/lib/video-library";

/**
 * D-170 (Alex 2026-12-08): video records kept in `jobs` rows (status "done", like the catalog
 * archive and the scenario series), so no SQL migration is needed:
 * - `video.subject`: a video for the whole subject or course (extra or summary material);
 * - `video.topic`: one more video to a lesson topic when the production table still has the
 *   old one-video-per-topic rule (the s47b migration was never applied there). Any number of
 *   videos per topic then works without touching the database schema.
 * Files sit in the same private `video_lessons` bucket.
 */
export const SUBJECT_VIDEO_TYPE = "video.subject";
export const TOPIC_VIDEO_TYPE = "video.topic";
const TYPES = [SUBJECT_VIDEO_TYPE, TOPIC_VIDEO_TYPE];

export interface SubjectVideoPayload {
  version: 1;
  subjectId: string;
  role: SubjectVideoRole;
  title: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
}
export interface TopicVideoPayload { version: 1; subjectId: string; topicId: string; storagePath: string; mimeType: string; sizeBytes: number }

export interface SubjectVideoRow { id: string; subjectId: string; role: SubjectVideoRole; title: string; storagePath: string; sizeBytes: number; createdAt: string }
export interface TopicExtraVideoRow { id: string; subjectId: string; topicId: string; storagePath: string; sizeBytes: number; createdAt: string }
/** Any jobs-stored video, for playback, preview, delete and replace. */
export interface StoredVideo { id: string; type: string; subjectId: string; topicId: string | null; storagePath: string }

type Row<P> = { id: string; type?: string; created_at: string; payload: P | null };

function toSubjectRow(row: Row<SubjectVideoPayload>): SubjectVideoRow | null {
  const p = row.payload;
  if (!p || p.version !== 1 || !p.subjectId || !(p.role in SUBJECT_VIDEO_ROLES)) return null;
  return { id: row.id, subjectId: p.subjectId, role: p.role, title: p.title, storagePath: p.storagePath, sizeBytes: p.sizeBytes, createdAt: row.created_at };
}

export function subjectVideoPath(familyId: string, subjectId: string, fileId: string, extension: string) {
  return `${familyId}/subject-${subjectId}-${fileId}.${extension}`;
}

export function isSubjectVideoPath(familyId: string, subjectId: string, path: string) {
  return new RegExp(`^${familyId}/subject-${subjectId}-[a-f0-9-]{36}\\.(mp4|webm|mov)$`, "i").test(path);
}

/** Every subject-wide video of the family (or of one subject), newest first. */
export async function listSubjectVideos(familyId: string, subjectId?: string): Promise<SubjectVideoRow[]> {
  let query = forFamily(familyId).select("jobs", "id,created_at,payload").eq("type", SUBJECT_VIDEO_TYPE);
  if (subjectId) query = query.eq("payload->>subjectId", subjectId);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(1000).returns<Row<SubjectVideoPayload>[]>();
  if (error) throw new Error("Не вдалося прочитати відео до предметів.");
  return (data ?? []).map(toSubjectRow).filter((row): row is SubjectVideoRow => !!row);
}

/** Extra topic videos (beyond the first one in `video_lessons`), oldest first. */
export async function listTopicExtraVideos(familyId: string, filter: { subjectId?: string; topicIds?: string[] } = {}): Promise<TopicExtraVideoRow[]> {
  let query = forFamily(familyId).select("jobs", "id,created_at,payload").eq("type", TOPIC_VIDEO_TYPE);
  if (filter.subjectId) query = query.eq("payload->>subjectId", filter.subjectId);
  if (filter.topicIds) {
    if (!filter.topicIds.length) return [];
    query = query.in("payload->>topicId", filter.topicIds);
  }
  const { data, error } = await query.order("created_at", { ascending: true }).limit(2000).returns<Row<TopicVideoPayload>[]>();
  if (error) throw new Error("Не вдалося прочитати відео до тем.");
  return (data ?? []).filter(row => row.payload?.version === 1 && row.payload.topicId).map(row => ({ id: row.id, subjectId: row.payload!.subjectId, topicId: row.payload!.topicId, storagePath: row.payload!.storagePath, sizeBytes: row.payload!.sizeBytes, createdAt: row.created_at }));
}

export async function getSubjectVideo(familyId: string, id: string): Promise<SubjectVideoRow | null> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,created_at,payload").eq("type", SUBJECT_VIDEO_TYPE).eq("id", id).maybeSingle<Row<SubjectVideoPayload>>();
  if (error) throw new Error("Не вдалося знайти відео.");
  return data ? toSubjectRow(data) : null;
}

export async function getStoredVideo(familyId: string, id: string): Promise<StoredVideo | null> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,type,created_at,payload").in("type", TYPES).eq("id", id).maybeSingle<Row<SubjectVideoPayload & { topicId?: string }>>();
  if (error) throw new Error("Не вдалося знайти відео.");
  const p = data?.payload;
  if (!data || p?.version !== 1 || !p.storagePath || !p.subjectId) return null;
  return { id: data.id, type: data.type ?? "", subjectId: p.subjectId, topicId: p.topicId ?? null, storagePath: p.storagePath };
}

export async function saveSubjectVideo(familyId: string, payload: Omit<SubjectVideoPayload, "version">): Promise<string> {
  const { data, error } = await forFamily(familyId).insert("jobs", { type: SUBJECT_VIDEO_TYPE, status: "done", payload: { version: 1, ...payload } }).select("id").single<{ id: string }>();
  if (error || !data) throw new Error(`saving the subject video failed: ${error?.message}`);
  return data.id;
}

export async function saveTopicExtraVideo(familyId: string, payload: Omit<TopicVideoPayload, "version">): Promise<string> {
  const { data, error } = await forFamily(familyId).insert("jobs", { type: TOPIC_VIDEO_TYPE, status: "done", payload: { version: 1, ...payload } }).select("id").single<{ id: string }>();
  if (error || !data) throw new Error(`saving the topic video failed: ${error?.message}`);
  return data.id;
}

export async function updateSubjectVideo(familyId: string, id: string, title: string, role: SubjectVideoRole) {
  const scope = forFamily(familyId);
  const { data, error } = await scope.select("jobs", "payload").eq("type", SUBJECT_VIDEO_TYPE).eq("id", id).maybeSingle<{ payload: SubjectVideoPayload }>();
  if (error || data?.payload?.version !== 1) throw new Error("Відео не знайдено.");
  const { error: saveError } = await scope.update("jobs", { payload: { ...data.payload, title, role } }).eq("type", SUBJECT_VIDEO_TYPE).eq("id", id);
  if (saveError) throw new Error("Не вдалося зберегти зміни.");
}

/** Points a jobs-stored video at a new, already verified file; the old file is removed afterwards. */
export async function replaceStoredVideoFile(familyId: string, id: string, storagePath: string, mimeType: string, sizeBytes: number): Promise<{ id: string; cleanupPending: boolean }> {
  const scope = forFamily(familyId);
  const { data, error } = await scope.select("jobs", "payload").in("type", TYPES).eq("id", id).maybeSingle<{ payload: TopicVideoPayload }>();
  if (error || data?.payload?.version !== 1) throw new Error("Відео не знайдено.");
  const oldPath = data.payload.storagePath;
  if (oldPath === storagePath) return { id, cleanupPending: false };
  const { error: saveError } = await scope.update("jobs", { payload: { ...data.payload, storagePath, mimeType, sizeBytes } }).in("type", TYPES).eq("id", id);
  if (saveError) throw new Error("Заміну не вдалося зберегти. Старий файл не видалено.");
  const removed = await scope.client.storage.from("video_lessons").remove([oldPath]).catch(() => ({ error: true }));
  return { id, cleanupPending: !!removed.error };
}

/** Removes the record first, then the file (a stray file is harmless, a record without a file is not). */
export async function deleteStoredVideo(familyId: string, id: string): Promise<{ cleanupPending: boolean }> {
  const scope = forFamily(familyId);
  const video = await getStoredVideo(familyId, id);
  if (!video || !video.storagePath.startsWith(`${familyId}/`)) throw new Error("video not found");
  const { error } = await scope.delete("jobs").in("type", TYPES).eq("id", id);
  if (error) throw new Error("Видалення не вдалося. Онови список.");
  const removed = await scope.client.storage.from("video_lessons").remove([video.storagePath]).catch(() => ({ error: true }));
  return { cleanupPending: !!removed.error };
}
