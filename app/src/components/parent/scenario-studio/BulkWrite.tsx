"use client";
import { useState } from "react";
import { PendingButton } from "@/components/parent/PendingButton";
import { bulkEstimateUsd, formatWait, SCENARIO_PARALLEL } from "@/lib/scenario-studio";

type Row = { index: number; title: string; written: boolean; queued: boolean };

/** Alex 2026-12-08: tick episodes and write all their scripts in one go; the total is shown before the launch. */
export function BulkWrite({ rows, action, busy, className }: { rows: Row[]; action: (form: FormData) => Promise<void>; busy: boolean; className: string }) {
  const [raw, setPicked] = useState<number[]>(() => rows.filter(r => !r.written && !r.queued).map(r => r.index));
  const picked = raw.filter(i => rows.some(r => r.index === i && !r.queued));
  const toggle = (index: number) => setPicked(p => p.includes(index) ? p.filter(i => i !== index) : [...p, index].sort((a, b) => a - b));
  const missing = rows.filter(r => !r.written && !r.queued).map(r => r.index);
  const seconds = Math.ceil(picked.length / SCENARIO_PARALLEL) * 150 + (picked.length ? 150 : 0);
  return <form action={action} className="rounded-2xl border border-p-line bg-p-surface p-5">
    <h2 className="text-lg font-bold">Написати кілька сценаріїв разом</h2>
    <p className="mt-1 text-sm text-p-muted">Познач серії — ШІ напише їх у фоні, по {SCENARIO_PARALLEL} одночасно. Сторінку можна закрити: готові сценарії з’являться тут самі.</p>
    <div className="mt-3 flex flex-wrap gap-3 text-sm font-bold">
      <button type="button" className="min-h-11 text-p-primary underline" onClick={() => setPicked(missing)}>Вибрати всі без сценарію</button>
      <button type="button" className="min-h-11 text-p-primary underline" onClick={() => setPicked(rows.filter(r => !r.queued).map(r => r.index))}>Вибрати всі</button>
      <button type="button" className="min-h-11 text-p-primary underline" onClick={() => setPicked([])}>Зняти все</button>
    </div>
    <ul className="mt-2 grid gap-1 sm:grid-cols-2">{rows.map(r => <li key={r.index}>
      <label className={`flex min-h-11 items-center gap-3 rounded-xl px-2 text-sm ${r.queued ? "opacity-60" : "cursor-pointer"}`}>
        <input type="checkbox" name="i" value={r.index} checked={picked.includes(r.index)} disabled={r.queued} onChange={() => toggle(r.index)} className="size-5" />
        <span><b>{r.index + 1}.</b> {r.title}{" "}<span className="text-xs text-p-muted">{r.queued ? "· уже пишеться" : r.written ? "· є сценарій, буде написано наново" : ""}</span></span>
      </label>
    </li>)}</ul>
    <p role="status" className="mt-3 text-sm font-bold">{picked.length
      ? `Буде написано ${picked.length} ${picked.length === 1 ? "сценарій" : picked.length < 5 ? "сценарії" : "сценаріїв"} ≈ $${bulkEstimateUsd(picked.length).toFixed(2)}, ${formatWait(seconds)}.`
      : "Нічого не вибрано."}</p>
    {busy && <p className="mt-1 text-sm text-p-muted">ШІ вже пише інші серії — вибрані стануть у чергу після них.</p>}
    {picked.length > 0 && <div className="mt-2"><PendingButton className={className} pending="Ставлю в чергу…" hint={null}>{busy ? "Додати в чергу" : "Написати вибрані"} ({picked.length})</PendingButton></div>}
  </form>;
}
