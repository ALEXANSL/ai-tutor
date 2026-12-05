"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { setAutoPrepLimitAction } from "@/app/actions/auto-prep";

export interface AutoPrepView { monthlyUsd: number; spent: number; reserved: number; recent: { label: string; date: string; createdAt: string }[] }
const LIMITS = [0, 100, 200, 300] as const;
const usd = (value: number) => `$${value.toFixed(value >= 10 ? 0 : 2)}`;

/** D-157: automatic preparation of the next two weeks of the school schedule, within a monthly limit. */
export function AutoPrepPanel({ view }: { view: AutoPrepView }) {
  const router = useRouter();
  const [pending, setPending] = useState(false); const [notice, setNotice] = useState(""); const [error, setError] = useState("");
  async function choose(limit: number) {
    if (pending || limit === view.monthlyUsd) return; setPending(true); setError(""); setNotice("");
    try {
      const result = await setAutoPrepLimitAction(limit);
      if (result.status === "error") { setError(result.message); return; }
      setNotice(limit ? `Збережено. ${result.launched ? `Уже запущено тем: ${result.launched}.` : "Нових тем із розкладу поки немає."}` : "Автопідготовку вимкнено. Уже запущені уроки доготуються.");
      router.refresh();
    } finally { setPending(false); }
  }
  return <section className="mb-6 rounded-2xl border border-p-line bg-p-surface p-5" aria-labelledby="auto-prep-title">
    <h2 id="auto-prep-title" className="text-lg font-bold">Автопідготовка уроків з розкладу</h2>
    <p className="mt-1 max-w-3xl text-sm text-p-muted">Щоночі Майстерня бере теми з розкладу на найближчі два тижні й сама готує урок з озвученою презентацією, спершу найближчі. Кожна тема готується один раз. Одна тема коштує приблизно $3–5.</p>
    <div role="group" aria-label="Ліміт на місяць" className="mt-3 flex flex-wrap gap-2">{LIMITS.map(limit => <button key={limit} type="button" disabled={pending} aria-pressed={view.monthlyUsd === limit} onClick={() => { void choose(limit); }} className={`min-h-11 rounded-xl border px-4 text-sm font-bold ${view.monthlyUsd === limit ? "border-p-primary bg-p-primary text-white" : "border-p-line"}`}>{limit ? `До ${usd(limit)} на місяць` : "Вимкнено"}</button>)}</div>
    {view.monthlyUsd > 0 && <p className="mt-3 text-sm">Цього місяця витрачено {usd(view.spent)}{view.reserved ? `, ще ${usd(view.reserved)} зарезервовано на уроки, що готуються` : ""} з {usd(view.monthlyUsd)}.</p>}
    {view.recent.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer font-bold">Останні запущені теми: {view.recent.length}</summary><ul className="mt-2 list-disc space-y-1 pl-5">{view.recent.map(item => <li key={`${item.label}${item.createdAt}`}>{item.date} · {item.label}</li>)}</ul></details>}
    {error && <p role="alert" className="mt-2 text-sm text-p-danger">{error}</p>}{notice && <p role="status" className="mt-2 text-sm font-bold text-p-primary">{notice}</p>}
  </section>;
}
