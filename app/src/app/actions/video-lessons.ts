"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireChild, requireParentAccess } from "@/server/auth/guards";
import { deleteVideoLesson, getParentVideoUrl, getVideoLessonUrlById, listTopicVideos, type TopicVideoOption } from "@/server/lessons/videoLessons";
import { listSubjectTopicOptions, type TopicOption } from "@/server/subjects/queries";
import { uk } from "@/i18n/uk";
import { deleteStoredVideo, getStoredVideo, updateSubjectVideo } from "@/server/videos/subject-videos";
import { SUBJECT_VIDEO_ROLES, type SubjectVideoRole } from "@/lib/video-library";

const uuidSchema = z.string().uuid();

/** "Завантажити матеріали" video-lesson uploader (S47) — topic dropdown populated after the parent picks a subject. */
export async function listSubjectTopicsForVideoAction(subjectId: string): Promise<TopicOption[]> {
  const { familyId } = await requireParentAccess();
  const parsed = uuidSchema.safeParse(subjectId);
  if (!parsed.success) return [];
  return listSubjectTopicOptions(familyId, parsed.data);
}

export type DeleteVideoLessonState = { status: "ok"; cleanupPending?: boolean } | { status: "error"; message: string };

/** Parent's "Відео-уроки" panel (S47) — removes both the DB row and the stored file. */
export async function deleteVideoLessonAction(id: string): Promise<DeleteVideoLessonState> {
  const { familyId } = await requireParentAccess();
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { status: "error", message: uk.common.error };
  let cleanupPending = false;
  try {
    const stored = await getStoredVideo(familyId, parsed.data).catch(() => null);
    cleanupPending = (stored ? await deleteStoredVideo(familyId, parsed.data) : await deleteVideoLesson(familyId, parsed.data)).cleanupPending;
  } catch {
    return { status: "error", message: uk.common.error };
  }
  revalidatePath("/parent/subjects", "layout");
  revalidatePath("/subject", "layout");
  revalidatePath("/parent/videos");
  revalidatePath("/videos");
  return { status: "ok", cleanupPending };
}

/** D-170: rename a subject-wide video or switch it between extra and summary material. */
export async function updateSubjectVideoAction(id: string, title: string, role: string): Promise<{ status: "ok" } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  const name = typeof title === "string" ? title.trim().slice(0, 200) : "";
  if (!uuidSchema.safeParse(id).success || !name || typeof role !== "string" || !(role in SUBJECT_VIDEO_ROLES)) return { status: "error", message: "Напиши назву відео." };
  try { await updateSubjectVideo(familyId, id, name, role as SubjectVideoRole); }
  catch (error) { return { status: "error", message: error instanceof Error ? error.message : uk.common.error }; }
  revalidatePath("/parent/videos"); revalidatePath("/videos"); revalidatePath("/subject", "layout");
  return { status: "ok" };
}

/** Parent may manage their own video even when its subject is hidden from the child. */
export async function getParentVideoUrlAction(id: string, download = false): Promise<{ status: "ok"; url: string } | { status: "error" }> {
  const { familyId } = await requireParentAccess();
  if (!uuidSchema.safeParse(id).success || typeof download !== "boolean") return { status: "error" };
  try { const url = await getParentVideoUrl(familyId, id, download); return url ? { status: "ok", url } : { status: "error" }; }
  catch { return { status: "error" }; }
}

/** Child's "🎬 Відео-урок" button (S47, every lesson viewer + the subject topic list) — the list of this topic's videos, fetched before any URL is signed (lets the button show a picker when there's more than one). */
export async function listTopicVideosAction(topicId: string): Promise<TopicVideoOption[]> {
  const { ctx } = await requireChild();
  const parsed = uuidSchema.safeParse(topicId);
  if (!parsed.success) return [];
  return listTopicVideos(ctx.familyId, parsed.data);
}

/** Signs one specific video's playback URL only when the child actually opens/picks it in the modal (S47b: a topic can have several). */
export async function getVideoLessonUrlAction(videoId: string): Promise<{ status: "ok"; url: string } | { status: "error" }> {
  const { ctx } = await requireChild();
  const parsed = uuidSchema.safeParse(videoId);
  if (!parsed.success) return { status: "error" };
  try {
    const url = await getVideoLessonUrlById(ctx.familyId, parsed.data);
    return url ? { status: "ok", url } : { status: "error" };
  } catch { return { status: "error" }; }
}

/** Same family/visibility check as playback; caller never supplies a URL. */
export async function inspectVideoDeliveryAction(videoId: string) {
  const { ctx } = await requireChild();
  if (!uuidSchema.safeParse(videoId).success) return { status: "error" as const };
  try {
    const url = await getVideoLessonUrlById(ctx.familyId, videoId);
    if (!url) return { status: "error" as const };
    const { probeVideoDelivery } = await import("@/lib/video-delivery-probe");
    return { status: "ok" as const, report: await probeVideoDelivery(url) };
  } catch { return { status: "error" as const }; }
}

/** D-170: attach or delete a file that reached storage without its record (parent «Відеотека»). */
export async function resolveUnattachedVideoAction(path: string, attach: boolean): Promise<{ status: "ok" } | { status: "error"; message: string }> {
  const { familyId } = await requireParentAccess();
  if (typeof path !== "string" || !path.startsWith(`${familyId}/`) || path.length > 300 || typeof attach !== "boolean") return { status: "error", message: uk.common.error };
  try {
    const { attachUnattachedVideo, deleteUnattachedVideo } = await import("@/server/videos/unattached");
    if (attach) { const { subjectId } = await attachUnattachedVideo(familyId, path); revalidatePath(`/subject/${subjectId}`); }
    else await deleteUnattachedVideo(familyId, path);
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : uk.common.error }; }
  revalidatePath("/parent/videos"); revalidatePath("/videos"); revalidatePath("/parent/subjects", "layout");
  return { status: "ok" };
}
