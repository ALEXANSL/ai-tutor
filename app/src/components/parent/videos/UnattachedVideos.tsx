"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { resolveUnattachedVideoAction } from "@/app/actions/video-lessons";
import { parentButton } from "@/app/parent/ui";
import type { UnattachedVideo } from "@/server/videos/unattached";

/** D-170: files that reached storage but were never attached to a lesson. One click attaches them. */
export function UnattachedVideos({ files, timeZone }: { files: UnattachedVideo[]; timeZone: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  async function resolve(file: UnattachedVideo, attach: boolean) {
    if (!attach && !window.confirm(`Видалити файл до уроку «${file.topicTitle}»? Цю дію не можна скасувати.`)) return;
    setBusy(file.path); setMessage("");
    const result = await resolveUnattachedVideoAction(file.path, attach).catch(() => ({ status: "error" as const, message: "Дію не завершено. Спробуй ще раз." }));
    setBusy("");
    setMessage(result.status === "ok" ? (attach ? `Відео прикріплено до уроку «${file.topicTitle}». Дитина вже його бачить.` : "Файл видалено.") : result.message);
    if (result.status === "ok") router.refresh();
  }
  if (!files.length) return message ? <p role="status" className="mb-6 rounded-xl border border-p-line bg-p-surface p-4 text-sm">{message}</p> : null;
  return <section aria-label="Неприкріплені відео" className="mb-8 rounded-2xl border-2 border-p-primary bg-p-surface p-5">
    <h2 className="text-lg font-bold">Завантажені, але не прикріплені відео ({files.length})</h2>
    <p className="mt-1 max-w-2xl text-sm text-p-muted">Ці файли вже лежать у сховищі, але не з’явилися в уроці. Перезавантажувати їх не треба: натисни «Прикріпити до уроку».</p>
    {message && <p role="status" className="mt-3 text-sm font-semibold">{message}</p>}
    <ul className="mt-4 space-y-3">{files.map(file => <li key={file.path} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-p-line p-3">
      <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-p-primary">{file.subjectName}</p><p className="font-bold">{file.topicTitle}</p><p className="text-sm text-p-muted">{(file.sizeBytes / 1024 / 1024).toFixed(1)} МБ{file.createdAt ? ` · завантажено ${new Date(file.createdAt).toLocaleString("uk-UA", { timeZone, dateStyle: "short", timeStyle: "short" })}` : ""}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={() => void resolve(file, true)} className={parentButton}>{busy === file.path ? "Прикріплюю…" : "Прикріпити до уроку"}</button><button type="button" disabled={!!busy} onClick={() => void resolve(file, false)} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-p-danger disabled:opacity-60">Видалити файл</button></div>
    </li>)}</ul>
  </section>;
}
