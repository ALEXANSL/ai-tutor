"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { attentionItemAction } from "@/app/actions/studio-attention";

/** D-204: restart or remove a stopped lesson right on its card in «Потрібна твоя увага». */
export function AttentionActions({ id, kind, title }: { id: string; kind: "lesson" | "presentation"; title: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (action: "restart" | "discard") => start(async () => {
    const result = await attentionItemAction({ id, kind, action });
    setConfirm(false); setNote({ ok: result.status === "ok", text: result.message });
    if (result.status === "ok") router.refresh();
  });
  const button = "inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-bold disabled:opacity-50";
  return <div className="flex flex-col gap-2 px-4 pb-4">
    {confirm ? <div role="group" aria-label={`Видалити «${title}»?`} className="flex flex-wrap items-center gap-2 rounded-xl bg-p-bg p-2">
      <span className="text-sm font-semibold">Видалити цю зупинену підготовку?</span>
      <button type="button" disabled={pending} onClick={() => run("discard")} className={`${button} border-p-danger text-p-danger`}>Так, видалити</button>
      <button type="button" disabled={pending} onClick={() => setConfirm(false)} className={`${button} border-p-line`}>Скасувати</button>
    </div> : <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} onClick={() => run("restart")} className={`${button} border-p-primary bg-p-primary text-white`}>↻ Перезапустити</button>
      <button type="button" disabled={pending} onClick={() => { setNote(null); setConfirm(true); }} className={`${button} border-p-line`}>🗑 Видалити</button>
    </div>}
    {pending && <p role="status" className="text-xs text-p-muted">Виконуємо…</p>}
    {note && !pending && <p role="status" className={`text-xs ${note.ok ? "text-p-muted" : "text-p-danger"}`}>{note.text}</p>}
  </div>;
}
