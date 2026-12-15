"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { listSubjectTopicsForVideoAction } from "@/app/actions/video-lessons";
import { withBusySignal } from "@/lib/busy-signal";
import { guardUnload, uploadToSignedUrlWithProgress, UploadStalledError, type UploadProgress } from "@/lib/signed-upload";
import { UploadBar } from "@/components/parent/UploadBar";
import { MAX_VIDEO_LESSON_BYTES } from "@/lib/upload-limits";
import type { SubjectOption } from "@/server/books/queries";
import type { TopicOption } from "@/server/subjects/queries";
import { uk } from "@/i18n/uk";
import { parentButton, parentInput } from "@/app/parent/ui";
import { SUBJECT_VIDEO_ROLES, type SubjectVideoRole } from "@/lib/video-library";

/**
 * S47 follow-up (Алекс 2026-10-23, "чому не з'явився інтерфейс"): the
 * subject-detail page's own "Відео-уроки" panel (buried under "Контент і
 * обслуговування") was never where a parent looks for an upload — every
 * OTHER import type lives here, on "Завантажити матеріали", with its own
 * subject picker. Same upload mechanism (signed Storage URL), topic
 * dropdown loads only after a subject is picked (one topic list per
 * subject, not all of them up front).
 */
export function VideoLessonUploadPanel({ subjects }: { subjects: SubjectOption[] }) {
  const t = uk.parent.contentAdmin.videoLessons;
  const [subjectId, setSubjectId] = useState("");
  const [topics, setTopics] = useState<TopicOption[]>([]);
  /** A topic id, or `subject:extra` / `subject:summary` for a video to the whole subject (D-170). */
  const [topicId, setTopicId] = useState("");
  const [videoTitle, setVideoTitle] = useState("");
  const wholeRole = topicId.startsWith("subject:") ? topicId.slice(8) as SubjectVideoRole : null;
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [phase, setPhase] = useState<"idle" | "uploading" | "done">("idle");
  const [message, setMessage] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const lock = useRef(false);
  const topicRequest = useRef(0);
  useEffect(() => () => { topicRequest.current++; }, []);

  async function onSubjectChange(value: string) {
    const request = ++topicRequest.current;
    setLoadingTopics(false);
    if (fileInput.current) fileInput.current.value = "";
    setSubjectId(value);
    setTopicId("");
    setTopics([]);
    setMessage("");
    setPhase("idle");
    if (!value) return;
    setLoadingTopics(true);
    try {
      const result = await listSubjectTopicsForVideoAction(value);
      if (request === topicRequest.current) setTopics(result);
    } catch {
      if (request === topicRequest.current) setMessage(t.failed);
    } finally {
      if (request === topicRequest.current) setLoadingTopics(false);
    }
  }

  async function upload(file: File) {
    if (lock.current) return;
    if (!topicId) { setMessage(t.pickTopicFirst); return; }
    if (wholeRole && !videoTitle.trim()) { setMessage("Напиши назву відео: так дитина знайде його у Відеотеці."); return; }
    const target = wholeRole ? { subjectId, role: wholeRole, title: videoTitle.trim() } : { topicId };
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
          body: JSON.stringify({ ...target, fileName: file.name, mimeType, size: file.size }),
        });
        if (!init.ok) {
          const body = (await init.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error === "too_large" ? t.tooLarge(MAX_VIDEO_LESSON_BYTES / 1024 / 1024) : body?.error === "unsupported_type" ? t.unsupportedType : t.failed);
        }
        const upload = (await init.json()) as { path: string; token: string };
        // Long Cache-Control on the stored object — see the same call in
        // `VideoLessonsPanel.tsx` for why.
        await uploadToSignedUrlWithProgress({ bucket: "video_lessons", path: upload.path, token: upload.token, file, cacheControl: "31536000", onProgress: setProgress })
          .catch(e => { throw e instanceof UploadStalledError ? e : new Error(t.failed); });

        const complete = await fetch("/api/parent/video-lessons/upload/complete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...target, storagePath: upload.path, mimeType, sizeBytes: file.size }),
        });
        if (!complete.ok) throw new Error(t.failed);

        setPhase("done");
        setMessage(t.done);
        setVideoTitle("");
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

  const busy = phase === "uploading";

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-p-muted">{t.hint}</p>
      <p className="text-xs text-p-muted">Для планшета рекомендовано MP4 з відео H.264 і звуком AAC. Саме розширення .mp4 не гарантує сумісність кодека.</p>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-bold text-p-text">
          Предмет або курс
          <select aria-label="Предмет або курс" className={parentInput} value={subjectId} disabled={busy} onChange={(e) => void onSubjectChange(e.target.value)}>
            <option value="">Оберіть предмет</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-bold text-p-text">
          Куди додати
          <select aria-label="Куди додати" className={parentInput} value={topicId} disabled={busy || !subjectId || loadingTopics} onChange={(e) => setTopicId(e.target.value)}>
            <option value="">{loadingTopics ? "Завантажую теми…" : t.pickTopic}</option>
            <optgroup label="До всього предмета">
              {(Object.keys(SUBJECT_VIDEO_ROLES) as SubjectVideoRole[]).map(role => <option key={role} value={`subject:${role}`}>⭐ {SUBJECT_VIDEO_ROLES[role]}</option>)}
            </optgroup>
            {topics.length > 0 && <optgroup label="До уроку">
              {topics.map((tp) => (
                <option key={tp.id} value={tp.id}>{tp.title}</option>
              ))}
            </optgroup>}
          </select>
        </label>
      </div>
      {wholeRole && <label className="flex flex-col gap-1.5 text-sm font-bold text-p-text">
        Назва відео
        <input className={parentInput} value={videoTitle} maxLength={200} disabled={busy} onChange={(e) => setVideoTitle(e.target.value)} placeholder={wholeRole === "summary" ? "Наприклад: Повторюємо все про Стародавню Грецію" : "Наприклад: Як жили люди в античні часи"} />
        <span className="text-xs font-normal text-p-muted">Дитина побачить це відео на сторінці предмета й у Відеотеці.</span>
      </label>}

      <div>
        <input
          ref={fileInput}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          disabled={busy || !topicId || (!!wholeRole && !videoTitle.trim())}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <button type="button" disabled={busy || !topicId || (!!wholeRole && !videoTitle.trim())} onClick={() => fileInput.current?.click()} className={parentButton}>
          {busy ? t.uploading : `📤 ${t.uploadButton}`}
        </button>
      </div>

      {progress && <UploadBar progress={progress} />}
      {message && (
        <p role={phase === "done" ? "status" : "alert"} className={`text-sm font-bold ${phase === "done" ? "text-p-success" : "text-p-danger"}`}>
          {message}
        </p>
      )}
      {phase === "done" && subjectId && (
        <Link href={`/parent/subjects/${subjectId}`} className="text-sm font-semibold text-p-primary underline">
          Переглянути відео-уроки цього предмета →
        </Link>
      )}
    </div>
  );
}
