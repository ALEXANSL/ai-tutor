"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { setAutoPrepLimitAction, setAutoPrepSubjectsAction } from "@/app/actions/auto-prep";

export interface AutoPrepView { monthlyUsd: number; spent: number; reserved: number; left: number; estimateUsd: number; subjects: { id: string; name: string; on: boolean }[] }
const LIMITS = [100, 200, 300] as const;
const usd = (value: number) => `$${value >= 10 || Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2)}`;

/** D-157a: the monthly limit of the week plan. D-194: the main subjects (one button in the week, first in «Наперед»); nothing is pre-ticked. */
export function AutoPrepPanel({ view }: { view: AutoPrepView }) {
  const router = useRouter();
  const [pending, setPending] = useState(false); const [error, setError] = useState("");
  async function run(work: () => Promise<{ status: string; message?: string }>) {
    if (pending) return; setPending(true); setError("");
    try { const result = await work(); if (result.status === "error") setError(result.message ?? "Не вдалося зберегти."); else router.refresh(); }
    finally { setPending(false); }
  }
  const toggle = (id: string) => run(() => setAutoPrepSubjectsAction(view.subjects.filter(s => s.id === id ? !s.on : s.on).map(s => s.id)));
  return <details id="limit" className="mb-4 scroll-mt-4 rounded-2xl border border-p-line bg-p-surface p-4 text-sm">
    <summary className="cursor-pointer font-bold">⚙️ Налаштування: ліміт {usd(view.monthlyUsd)} на місяць (витрачено {usd(view.spent)}{view.reserved ? `, ще ${usd(view.reserved)} готується` : ""}) · основних предметів: {view.subjects.filter(subject => subject.on).length}</summary>
    {view.subjects.length > 0 && <fieldset className="mt-3"><legend className="font-bold">Основні предмети: кнопка «Вибрати основні предмети» в розкладі й перші в «Наперед за підручником»</legend><div className="mt-2 flex flex-wrap gap-2">{view.subjects.map(subject => <label key={subject.id} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 ${subject.on ? "border-p-primary font-bold" : "border-p-line text-p-muted"}`}><input type="checkbox" checked={subject.on} disabled={pending} onChange={() => { void toggle(subject.id); }} />{subject.name}</label>)}</div></fieldset>}
    <p className="mt-3 font-bold">Ліміт на місяць</p>
    <div role="group" aria-label="Ліміт на місяць" className="mt-2 flex flex-wrap gap-2">{LIMITS.map(limit => <button key={limit} type="button" disabled={pending} aria-pressed={view.monthlyUsd === limit} onClick={() => { if (limit !== view.monthlyUsd) void run(() => setAutoPrepLimitAction(limit)); }} className={`min-h-11 rounded-xl border px-4 font-bold ${view.monthlyUsd === limit ? "border-p-primary bg-p-primary text-white" : "border-p-line"}`}>До {usd(limit)}</button>)}</div>
    <p className="mt-2 text-p-muted">Один урок з озвученою презентацією коштує приблизно {usd(view.estimateUsd)}. Коли ліміт вичерпано, нові уроки не запускаються до наступного місяця.</p>
    {error && <p role="alert" className="mt-2 text-p-danger">{error}</p>}
  </details>;
}
