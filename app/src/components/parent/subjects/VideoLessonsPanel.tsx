"use client";

import Link from "next/link";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteVideoLessonAction } from "@/app/actions/video-lessons";
import { withBusySignal } from "@/lib/busy-signal";
import { guardUnload, uploadToSignedUrlWithProgress, UploadStalledError, type UploadProgress } from "@/lib/signed-upload";
import { UploadBar } from "@/components/parent/UploadBar";
import { MAX_VIDEO_LESSON_BYTES } from "@/lib/upload-limits";
import { uk } from "@/i18n/uk";
import type { VideoLessonRow } from "@/server/lessons/videoLessons";

export interface VideoTopicOption {
  id: string;
  title: string;
}

/**
 * S47 (PO decision 2026-10-27, Алекс: "давай спробуємо додати" три готові
 * Pictory-відеоуроки з історії) — parent picks one of this subject's
 * EXISTING topics by its own title (no new entity, no subject picker: this
 * panel already lives inside that subject's own detail page) and uploads
 * the video file. Same signed-upload-URL mechanism as
 * `UnifiedCourseImportPanel.tsx` (browser → Supabase Storage directly,
 * bypassing Vercel's ~4.5 MB function body limit).
 */
export function VideoLessonsPanel({ topics, initialVideos, initialTopicId = "" }: { topics: VideoTopicOption[]; initialVideos: VideoLessonRow[]; initialTopicId?: string }) {
  const t = uk.parent.contentAdmin.videoLessons;
  const router = useRouter();
  // Old topic bindings remain accessible in the independent subject video list.
  // Explain the binding without asking the parent to delete/re-upload files.
  const visibleTopicIds = new Set(topics.map((tp) => tp.id));
  const [videos, setVideos] = useState(initialVideos);
  const [topicId, setTopicId] = useState(initialTopicId);
  const [phase, setPhase] = useState<"idle" | "uploading" | "done">("idle");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const lock = useRef(false);

  async function upload(file: File) {
    if (lock.current) return;
    if (!topicId) { setMessage(t.pickTopicFirst); return; }
    if (!file.size || file.size > MAX_VIDEO_LESSON_BYTES) {
      setMessage(t.tooLarge(MAX_VIDEO_LESSON_BYTES / 1024 / 1024));
      return;
    }
    lock.current = true;
    setMessage("");
    setPhase("uploading");
    setProgress({ loaded: 0, total: file.size });
    const release = guardUnload();
    try {
      await withBusySignal(async () => {
        const mimeType = file.type || "video/mp4";
        const init = await fetch("/api/parent/video-lessons/upload", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ topicId, fileName: file.name, mimeType, size: file.size }),
        });
        if (!init.ok) {
          const body = (await init.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error === "too_large" ? t.tooLarge(MAX_VIDEO_LESSON_BYTES / 1024 / 1024) : body?.error === "unsupported_type" ? t.unsupportedType : t.failed);
        }
        const upload = (await init.json()) as { path: string; token: string };
        // Long Cache-Control on the stored object (S47 follow-up, Алекс:
        // "відео завантажується уривками"): the browser then caches the
        // bytes it already fetched for this signed URL instead of
        // re-requesting them, so re-watching the same video within one
        // open never re-downloads. The TTL-limited signed URL itself (not
        // this header) is still what keeps the object private.
        await uploadToSignedUrlWithProgress({ bucket: "video_lessons", path: upload.path, token: upload.token, file, cacheControl: "31536000", onProgress: setProgress })
          .catch(e => { throw e instanceof UploadStalledError ? e : new Error(t.failed); });

        const complete = await fetch("/api/parent/video-lessons/upload/complete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ topicId, storagePath: upload.path, mimeType, sizeBytes: file.size }),
        });
        if (!complete.ok) throw new Error(t.failed);
        const { id } = (await complete.json()) as { id: string };

        const topicTitle = topics.find((tp) => tp.id === topicId)?.title ?? "?";
        setVideos((prev) => [{ id, topicId, topicTitle, sizeBytes: file.size, createdAt: new Date().toISOString() }, ...prev]);
        setPhase("done");
        setMessage(t.done);
        router.refresh();
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t.failed);
      setPhase("idle");
    } finally {
      release();
      setProgress(null);
      lock.current = false;
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function remove(video: VideoLessonRow) {
    if (!window.confirm(t.deleteConfirm)) return;
    setBusyId(video.id);
    setMessage("");
    try {
      const result = await withBusySignal(() => deleteVideoLessonAction(video.id));
      if (result.status === "error") { setMessage(result.message); return; }
      setVideos((prev) => prev.filter((v) => v.id !== video.id));
      setMessage(result.cleanupPending ? "Відео прибрано зі списку, але старий файл залишився у сховищі. Для очищення потрібна перевірка сховища." : "Відео видалено. Текстовий урок збережено.");
      setPhase("done");
    } catch { setMessage("Не вдалося завершити видалення. Онови список і спробуй ще раз."); }
    finally { setBusyId(null); }
  }

  const busy = phase === "uploading";

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-p-muted">{t.hint}</p>
      <Link href="/parent/videos" className="inline-flex min-h-11 items-center text-sm font-semibold text-p-primary">Відеотека: переглянути, скачати або замінити відео →</Link>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="flex flex-col gap-1.5 text-[13px] font-bold text-p-text">
          {t.topicLabel}
          <select className="min-h-11 w-full rounded-xl border border-p-line bg-p-bg px-3 text-[14px] text-p-text outline-none focus:border-p-primary" value={topicId} disabled={busy} onChange={(e) => setTopicId(e.target.value)}>
            <option value="">{t.pickTopic}</option>
            {topics.map((tp) => (
              <option key={tp.id} value={tp.id}>{tp.title}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 self-end text-[13px] font-bold text-p-text">
          <input
            ref={fileInput}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            disabled={busy || !topicId}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            disabled={busy || !topicId}
            onClick={() => fileInput.current?.click()}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-p-primary px-4 text-[14px] font-bold text-white disabled:opacity-60"
          >
            {busy ? t.uploading : `📤 ${t.uploadButton}`}
          </button>
        </label>
      </div>
      {progress && <UploadBar progress={progress} />}
      {message && (
        <p role={phase === "done" ? "status" : "alert"} className={`text-[13px] font-bold ${phase === "done" ? "text-p-success" : "text-p-danger"}`}>
          {message}
        </p>
      )}

      {videos.length === 0 ? (
        <p className="text-[13px] text-p-muted">{t.empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-p-line rounded-xl border border-p-line">
          {videos.map((video) => (
            <li key={video.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate font-bold">🎬 {video.topicTitle}</span>
              {!visibleTopicIds.has(video.topicId) && (
                <span className="shrink-0 rounded-full bg-p-bg px-2 py-0.5 text-[10.5px] font-extrabold text-p-muted" title={t.hiddenTopicWarningHint}>
                  {t.hiddenTopicWarning}
                </span>
              )}
              <span className="shrink-0 text-[11.5px] text-p-muted">{(video.sizeBytes / 1024 / 1024).toFixed(1)} МБ</span>
              <button
                type="button"
                onClick={() => remove(video)}
                disabled={busyId === video.id}
                className="shrink-0 rounded-lg px-2 py-1 text-[11.5px] font-bold text-p-danger disabled:cursor-not-allowed disabled:text-p-muted"
              >
                {t.delete}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
