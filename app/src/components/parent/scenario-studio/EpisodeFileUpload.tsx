"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { withBusySignal } from "@/lib/busy-signal";
import { guardUnload, uploadToSignedUrlWithProgress, UploadStalledError, type UploadProgress } from "@/lib/signed-upload";
import { MAX_VIDEO_LESSON_BYTES, MAX_VIDEO_LESSON_LABEL } from "@/lib/upload-limits";
import { parentButton } from "@/app/parent/ui";
import { UploadBar } from "@/components/parent/UploadBar";

/** Alex 2026-12-09: the finished episode video from the computer (Pictory gives no direct file link).
 * The file goes straight to private storage; YouTube only after «Викласти цю серію на YouTube». */
export function EpisodeFileUpload({ seriesId, index, file }: { seriesId: string; index: number; file: { name?: string; size?: number } | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy: boolean; message: string | null }>({ busy: false, message: null });
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const tooBig = `Файл завеликий: до ${MAX_VIDEO_LESSON_LABEL}.`;

  const call = async (body: object) => {
    const res = await fetch("/api/parent/scenario-studio/episode-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seriesId, index, ...body }) });
    const json = (await res.json().catch(() => ({}))) as { error?: string; path?: string; token?: string };
    if (!res.ok) throw new Error(json.error === "too_large" ? tooBig : json.error === "unsupported_type" ? "Потрібне відео MP4, MOV або WEBM." : "Не вдалося зберегти відео. Спробуй ще раз.");
    return json;
  };

  const upload = async (picked: File) => {
    setState({ busy: true, message: "Завантажую відео… Не закривай сторінку." });
    setProgress({ loaded: 0, total: picked.size });
    const release = guardUnload();
    try {
      await withBusySignal(async () => {
        if (picked.size > MAX_VIDEO_LESSON_BYTES) throw new Error(tooBig);
        const mimeType = picked.type || "video/mp4";
        const init = await call({ action: "init", mimeType, size: picked.size });
        await uploadToSignedUrlWithProgress({ bucket: "video_lessons", path: init.path!, token: init.token!, file: picked, onProgress: setProgress })
          .catch(e => { throw e instanceof UploadStalledError ? e : new Error("Не вдалося завантажити файл. Спробуй ще раз."); });
        setState({ busy: true, message: "Зберігаю…" });
        await call({ action: "save", path: init.path, name: picked.name, size: picked.size });
      });
      setState({ busy: false, message: "Відео завантажено. Тепер можна викласти серію на YouTube." });
      router.refresh();
    } catch (e) {
      setState({ busy: false, message: (e as Error).message });
    } finally {
      release();
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async () => {
    setState({ busy: true, message: null });
    try { await call({ action: "remove" }); setState({ busy: false, message: null }); router.refresh(); }
    catch (e) { setState({ busy: false, message: (e as Error).message }); }
  };

  const link = `/api/parent/scenario-studio/episode-file?seriesId=${seriesId}&index=${index}`;

  return <div className="mt-3 flex flex-col gap-2 text-sm">
    {file && <p>Відео серії: <b>{file.name ?? "файл"}</b>{file.size ? ` · ${(file.size / 1024 / 1024).toFixed(0)} МБ` : ""}</p>}
    {file && <div className="flex flex-wrap items-center gap-2">
      <a href={link} target="_blank" rel="noreferrer" className={parentButton}>▶ Переглянути відео</a>
      <a href={`${link}&download=1`} className="inline-flex min-h-11 items-center rounded-xl px-3 font-bold underline">Зберегти файл</a>
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      <label className={`${parentButton} cursor-pointer ${state.busy ? "pointer-events-none opacity-60" : ""}`}>
        {file ? "Замінити відео" : "⬆ Завантажити відео з комп’ютера"}
        <input ref={input} type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" disabled={state.busy}
          onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
      </label>
      {file && <button type="button" onClick={() => void remove()} disabled={state.busy} className="min-h-11 rounded-xl px-3 font-bold text-p-danger">Прибрати</button>}
    </div>
    {state.message && <p role="status">{state.message}</p>}
    {progress && <UploadBar progress={progress} />}
  </div>;
}
