"use client";
import { useRef, useState, type FormEvent } from "react";
import type { Action, Kind, Plan } from "@/lib/youtube-growth/contracts";
import { ask } from "../api";
import { Field, Note, button, card, field, mainButton } from "../ui";
import { FIELD, GOAL } from "./words";

const area = `${field} min-h-24 py-2`;
const FIRST: Plan = { field: "title", check: "", goal: "impressionsCtr", guard: "averageViewDuration", days: 14, stop: "" };

/** What changes, how it is judged and when to stop: written down before anything is changed. */
export function PlanForm({ kind, videoId, action, onSaved, onCancel }: { kind: Kind; videoId: string; action?: Action; onSaved: (a: Action) => void; onCancel?: () => void }) {
  const [plan, setPlan] = useState<Plan>(action?.plan ?? FIRST), [busy, setBusy] = useState(false), [error, setError] = useState("");
  // The same key for a repeated press, so a lost answer does not make a second card.
  const [key] = useState(() => crypto.randomUUID()), message = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Plan>) => setPlan(p => ({ ...p, ...patch })), clash = plan.goal === plan.guard;
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const answer = await ask<Action>(action ? `${kind}/actions/${action.id}` : `${kind}/actions`, { method: action ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action ? { version: action.version, to: "plan", plan } : { key, videoId, plan }) });
    setBusy(false);
    if (answer.ok) return onSaved(answer.data);
    setError(answer.message); requestAnimationFrame(() => message.current?.focus());
  }
  return <form className={`${card} grid grid-cols-1 gap-4`} onSubmit={e => void save(e)}>
    <h3 className="text-lg font-bold">{action ? "Змінити план" : "Що перевіряємо"}</h3>
    <div ref={message} tabIndex={-1} role="alert" className="outline-none">{error && <Note tone="bad" title="Не збережено">{error} Твій текст лишився у формі.</Note>}</div>
    <Field label="Що змінюємо"><select className={field} value={plan.field} disabled={!!action} onChange={e => set({ field: e.target.value as Plan["field"] })}>{(["title", "thumbnail"] as const).map(f => <option key={f} value={f}>{FIELD[f]}</option>)}</select></Field>
    <p className="text-[13px] text-p-muted">Одна зміна за раз, інакше не зрозуміти, що допомогло.</p>
    <Field label="Що не так і яка ідея"><textarea className={area} required maxLength={1000} value={plan.check} onChange={e => set({ check: e.target.value })} /></Field>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-3">
      <Field label="Має зрости"><select className={field} value={plan.goal} onChange={e => set({ goal: e.target.value as Plan["goal"] })}>{Object.entries(GOAL).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
      <Field label="Не має впасти"><select className={field} value={plan.guard} aria-invalid={clash} onChange={e => set({ guard: e.target.value as Plan["guard"] })}>{Object.entries(GOAL).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
      <Field label="Скільки чекати"><select className={field} value={plan.days} onChange={e => set({ days: Number(e.target.value) as Plan["days"] })}>{[7, 14, 28].map(d => <option key={d} value={d}>{d} днів</option>)}</select></Field>
    </div>
    {clash && <p role="alert" className="text-sm font-bold">⚠ Вибери два різні показники.</p>}
    <Field label="Коли повернути, як було"><textarea className={area} required maxLength={500} value={plan.stop} onChange={e => set({ stop: e.target.value })} /></Field>
    <div className="flex flex-wrap gap-3"><button className={mainButton} disabled={busy || clash || !plan.check.trim() || !plan.stop.trim()}>{busy ? "Зберігаємо…" : action ? "Зберегти план" : "Зберегти чернетку"}</button>{onCancel && <button type="button" className={button} disabled={busy} onClick={onCancel}>Скасувати</button>}</div>
  </form>;
}
