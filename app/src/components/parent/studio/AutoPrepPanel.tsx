"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { decideAutoPrepAction, setAutoPrepLimitAction, setAutoPrepSubjectsAction } from "@/app/actions/auto-prep";
import { parentButton } from "@/app/parent/ui";

export interface AutoPrepView {
  monthlyUsd: number; spent: number; reserved: number; estimateUsd: number;
  proposals: { key: string; date: string; subject: string; topic: string; homework: number }[];
  recent: { label: string; date: string; createdAt: string }[];
  subjects: { id: string; name: string; on: boolean }[];
}
const LIMITS = [100, 200, 300] as const;
const usd = (value: number) => `$${value.toFixed(value >= 10 || Number.isInteger(value) ? 0 : 2)}`;
const day = (date: string) => new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

/** Alex 2026-12-06: topics of the next two weeks are proposed; only what the parent approves is prepared. */
export function AutoPrepPanel({ view }: { view: AutoPrepView }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(view.proposals.map(item => item.key)));
  const [pending, setPending] = useState(false); const [notice, setNotice] = useState(""); const [error, setError] = useState("");
  const left = Math.max(0, view.monthlyUsd - view.spent - view.reserved);
  const chosen = useMemo(() => view.proposals.filter(item => picked.has(item.key)), [view.proposals, picked]);
  const cost = chosen.length * view.estimateUsd;

  async function run<T extends { status: string; message?: string }>(work: () => Promise<T>, done: (result: T) => string) {
    if (pending) return; setPending(true); setError(""); setNotice("");
    try { const result = await work(); if (result.status === "error") setError(result.message ?? "Не вдалося."); else { setNotice(done(result)); router.refresh(); } }
    finally { setPending(false); }
  }
  const decide = (keys: string[], decision: "prepare" | "skip") => run(() => decideAutoPrepAction({ keys, decision }), result => result.status !== "ok" ? "" : decision === "skip"
    ? `Пропущено тем: ${result.skipped}. Їх більше не пропонуватиму.`
    : `Поставлено в підготовку: ${result.launched}. Уроки з’являться в «Моїх чернетках», презентації готуються самі.${result.waiting ? ` Ще ${result.waiting} не вмістилися в місячний ліміт.` : ""}`);
  const toggle = (key: string) => setPicked(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const toggleSubject = (id: string) => run(() => setAutoPrepSubjectsAction(view.subjects.filter(s => s.id === id ? !s.on : s.on).map(s => s.id)), () => "Предмети збережено.");

  return <section className="mb-6 rounded-2xl border border-p-line bg-p-surface p-5" aria-labelledby="auto-prep-title">
    <h2 id="auto-prep-title" className="text-lg font-bold">Теми з розкладу на два тижні</h2>
    <p className="mt-1 max-w-3xl text-sm text-p-muted">Тут теми, які вчителі вказали в щоденнику на найближчі 14 днів. Познач потрібні й натисни «Підготувати». Без вашого підтвердження нічого не створюється. Одна тема — урок з озвученою презентацією, приблизно {usd(view.estimateUsd)}.</p>
    <p className="mt-2 text-sm">Цього місяця витрачено {usd(view.spent)}{view.reserved ? ` (ще ${usd(view.reserved)} на уроки, що готуються)` : ""} з {usd(view.monthlyUsd)}. Залишок ≈ {usd(left)}.</p>

    {view.proposals.length ? <>
      <div className="mt-3 flex flex-wrap gap-2 text-sm"><button type="button" className="min-h-11 rounded-xl border border-p-line px-3" onClick={() => setPicked(new Set(view.proposals.map(item => item.key)))}>Позначити всі</button><button type="button" className="min-h-11 rounded-xl border border-p-line px-3" onClick={() => setPicked(new Set())}>Зняти всі</button></div>
      <ul className="mt-3 divide-y divide-p-line rounded-xl border border-p-line">{view.proposals.map(item => <li key={item.key} className="flex flex-wrap items-center gap-3 p-3">
        <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={picked.has(item.key)} disabled={pending} onChange={() => toggle(item.key)} /><span><span className="block text-xs text-p-muted">{day(item.date)} · {item.subject}{item.homework ? " · є ДЗ" : ""}</span><span className="block font-bold">{item.topic}</span></span></label>
        <button type="button" disabled={pending} onClick={() => { void decide([item.key], "skip"); }} className="min-h-11 rounded-xl px-3 text-sm text-p-muted underline">Не готувати</button>
      </li>)}</ul>
      <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" disabled={pending || !chosen.length} onClick={() => { void decide(chosen.map(item => item.key), "prepare"); }} className={parentButton}>{pending ? "Ставлю в чергу…" : `Підготувати вибрані: ${chosen.length} (≈ ${usd(cost)})`}</button>{cost > left && <span className="text-sm font-bold text-p-danger">Більше за залишок ліміту: підготуються найближчі, що вміщуються.</span>}</div>
    </> : <p className="mt-3 text-sm text-p-muted">Нових тем немає. Теми з’являються, коли вчителі вносять їх у щоденник і розклад синхронізується.</p>}

    {error && <p role="alert" className="mt-2 text-sm text-p-danger">{error}</p>}{notice && <p role="status" className="mt-2 text-sm font-bold text-p-primary">{notice}</p>}

    {view.recent.length > 0 && <details className="mt-4 text-sm"><summary className="cursor-pointer font-bold">Уже в підготовці: {view.recent.length}</summary><ul className="mt-2 list-disc space-y-1 pl-5">{view.recent.map(item => <li key={`${item.label}${item.createdAt}`}>{item.date} · {item.label}</li>)}</ul></details>}

    <details className="mt-4 text-sm"><summary className="cursor-pointer font-bold">Налаштування: предмети й ліміт</summary>
      {view.subjects.length > 0 && <fieldset className="mt-3"><legend className="font-bold">Які предмети пропонувати</legend><div className="mt-2 flex flex-wrap gap-2">{view.subjects.map(subject => <label key={subject.id} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 ${subject.on ? "border-p-primary font-bold" : "border-p-line text-p-muted"}`}><input type="checkbox" checked={subject.on} disabled={pending} onChange={() => { void toggleSubject(subject.id); }} />{subject.name}</label>)}</div></fieldset>}
      <div role="group" aria-label="Ліміт на місяць" className="mt-3 flex flex-wrap gap-2">{LIMITS.map(limit => <button key={limit} type="button" disabled={pending} aria-pressed={view.monthlyUsd === limit} onClick={() => { if (limit !== view.monthlyUsd) void run(() => setAutoPrepLimitAction(limit), () => "Ліміт збережено."); }} className={`min-h-11 rounded-xl border px-4 font-bold ${view.monthlyUsd === limit ? "border-p-primary bg-p-primary text-white" : "border-p-line"}`}>До {usd(limit)} на місяць</button>)}</div>
    </details>
  </section>;
}
