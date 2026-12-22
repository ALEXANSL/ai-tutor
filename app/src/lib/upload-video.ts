"use client";
import { uploadToSignedUrlWithProgress, UploadStalledError, type UploadProgress } from "@/lib/signed-upload";
import { MAX_VIDEO_LESSON_BYTES, MAX_VIDEO_LESSON_LABEL } from "@/lib/upload-limits";

/** Bytes go directly to private Storage; completion verifies metadata before changing any binding. */
export async function uploadReplacementVideo(file: File, topicId: string, replaceVideoId: string, onProgress?: (p: UploadProgress) => void): Promise<{ cleanupPending: boolean }> {
  if (!file.size || file.size > MAX_VIDEO_LESSON_BYTES) throw new Error(`Обери відео до ${MAX_VIDEO_LESSON_LABEL}.`);
  const mimeType = file.type || "video/mp4";
  const init = await fetch("/api/parent/video-lessons/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topicId, fileName: file.name, mimeType, size: file.size }) });
  if (!init.ok) throw new Error("Не вдалося почати завантаження. Підтримуються MP4, WebM і MOV.");
  const { path, token } = await init.json() as { path: string; token: string };
  await uploadToSignedUrlWithProgress({ bucket: "video_lessons", path, token, file, cacheControl: "31536000", onProgress })
    .catch(e => { throw e instanceof UploadStalledError ? e : new Error("Завантаження не завершилося. Поточне відео не змінено."); });
  const complete = await fetch("/api/parent/video-lessons/upload/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topicId, storagePath: path, mimeType, sizeBytes: file.size, replaceVideoId }) });
  if (!complete.ok) throw new Error("Не вдалося підтвердити заміну. Онови відеотеку перед повторною спробою.");
  const result = await complete.json() as { cleanupPending?: boolean };
  return { cleanupPending: !!result.cleanupPending };
}
