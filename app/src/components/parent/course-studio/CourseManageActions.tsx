"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { manageCourseAction } from "@/app/actions/course-studio";

/**
 * D-227: «в архів» / «повернути» / «видалити» on a course or an unlaunched course draft.
 * Delete always asks once more right on the card; the server refuses what the child sees or YouTube has.
 */
export function CourseManageActions({ id, kind, title, archived = false, afterDelete }: { id: string; kind: "course" | "draft"; title: string; archived?: boolean; afterDelete?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (action: "archive" | "restore" | "delete") => start(async () => {
    const result = await manageCourseAction({ kind, id, action });
    setConfirm(false); setNote({ ok: result.status === "ok", text: result.message });
    if (result.status !== "ok") return;
    if (action === "delete" && afterDelete) router.push(afterDelete); else router.refresh();
  });
  const button = "inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-bold disabled:opacity-50";
  return <div className="flex flex-col gap-2">
    {confirm ? <div role="group" aria-label={`Видалити «${title}»?`} className="flex flex-wrap items-center gap-2 rounded-xl bg-p-bg p-2">
      <span className="text-sm font-semibold">Видалити {kind === "draft" ? "чернетку" : "курс і всі його модулі"} назавжди?</span>
      <button type="button" disabled={pending} onClick={() => run("delete")} className={`${button} border-p-danger text-p-danger`}>Так, видалити</button>
      <button type="button" disabled={pending} onClick={() => setConfirm(false)} className={`${button} border-p-line`}>Скасувати</button>
    </div> : <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} onClick={() => run(archived ? "restore" : "archive")} className={`${button} border-p-line`}>{archived ? "↩ Повернути з архіву" : "🗄 В архів"}</button>
      <button type="button" disabled={pending} onClick={() => { setNote(null); setConfirm(true); }} className={`${button} border-p-line`}>🗑 Видалити</button>
    </div>}
    {pending && <p role="status" className="text-xs text-p-muted">Виконуємо…</p>}
    {note && !pending && <p role="status" className={`text-xs ${note.ok ? "text-p-muted" : "text-p-danger"}`}>{note.text}</p>}
  </div>;
}
