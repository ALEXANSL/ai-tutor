"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Action, ChangeActionInput, Result } from "@/lib/youtube-growth/contracts";
import { doubts, mayEdit } from "@/lib/youtube-growth/decisions";
import { dayName } from "@/lib/youtube-growth/view";
import { ask } from "../api";
import { Field, Note, button, card, dangerButton, field, mainButton } from "../ui";
import { PlanForm } from "./PlanForm";
import { Variants } from "./Variants";
import { FIELD, GOAL, STATUS, VERDICT, summaryOf } from "./words";

const area = `${field} min-h-24 py-2`;
type Step<T = ChangeActionInput> = T extends { version: number } ? Omit<T, "version"> : never;
const DONE: Record<ChangeActionInput["to"], string> = {
  plan: "План збережено.", draft: "Рішення знову в чернетках.", in_review: "Рішення передано на перевірку.", approved: "Варіант схвалено в застосунку. На YouTube ще нічого не змінилося.",
  observed: "Записано, що зміна вже на YouTube.", evaluated: "Підсумок записано.", closed: "Рішення завершено.", rejected: "Рішення відхилено.", deferred: "Рішення відкладено.",
};

/** One open decision: its plan, the variants and the one next step. */
export function Editor({ action: a, canManage, when, onChanged, reload }: { action: Action; canManage: boolean; when: (iso: string) => string; onChanged: (a: Action) => void; reload: () => Promise<Action | null> }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(""), [error, setError] = useState(""), [form, setForm] = useState<"" | "plan" | "rejected" | "deferred">("");
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => { if (said || error) result.current?.focus(); }, [said, error]);
  async function go(step: Step) {
    setBusy(true); setError(""); setSaid("");
    const answer = await ask<Action>(`${a.kind}/actions/${a.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: a.version, ...step }) });
    setBusy(false);
    if (!answer.ok) { setError(answer.message); if (answer.code === "version_conflict" || answer.code === "wrong_step") await reload(); return; }
    setForm(""); setSaid(DONE[step.to]); onChanged(answer.data);
  }
  const chosen = a.variants.find(v => v.id === a.chosenId), edits = canManage && mayEdit(a.status), notes = doubts(!!a.evidence?.mixed, a.result);
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <div ref={result} tabIndex={-1} role="status" className="outline-none">{error ? <Note tone="bad" title="Не змінено">{error}</Note> : said && <Note tone="ok" title="Готово">{said}</Note>}</div>
    {form === "plan" ? <PlanForm kind={a.kind} videoId={a.videoId} action={a} onCancel={() => setForm("")} onSaved={next => { setForm(""); setSaid(DONE.plan); onChanged(next); }} />
      : <section className={`${card} grid grid-cols-1 gap-2 break-words`}>
        <p><b>{STATUS[a.status]}</b> <span className="text-sm text-p-muted">· {when(a.updatedAt)}</span></p>
        {a.reason && <p className="text-sm">Причина: {a.reason}{a.dueAt && `. Повернутися ${dayName(a.dueAt)}`}</p>}
        <h3 className="text-lg font-bold">{FIELD[a.plan.field]}: що перевіряємо</h3><p>{a.plan.check}</p>
        <p className="text-sm text-p-muted">Має зрости: {GOAL[a.plan.goal]}. Не має впасти: {GOAL[a.plan.guard]}. Чекаємо {a.plan.days} днів. Повернути, якщо: {a.plan.stop}</p>
        {canManage && a.status === "draft" && <div><button type="button" className={button} onClick={() => setForm("plan")}>Змінити план</button></div>}
      </section>}
    {a.status !== "deferred" && <Variants action={a} editable={edits} busy={busy} onChanged={next => { setError(""); setSaid(a.status === "approved" ? "Новий варіант збережено, рішення знову в чернетках." : ""); onChanged(next); }} reload={reload}
      onApprove={a.status === "in_review" && canManage ? variantId => void go({ to: "approved", variantId }) : undefined} />}
    {canManage && form !== "plan" && <section className={`${card} grid grid-cols-1 gap-3 break-words`}><h3 className="text-lg font-bold">Наступний крок</h3>
      {a.status === "draft" && <><p className="text-sm">{a.variants.length ? "Коли варіанти готові, перечитай їх свіжим оком на наступному кроці." : "Спершу додай хоча б один варіант."}</p><Row><button type="button" className={mainButton} disabled={busy || !a.variants.length} onClick={() => void go({ to: "in_review" })}>На перевірку</button></Row></>}
      {a.status === "in_review" && <><p className="text-sm">Вибери варіант вище й натисни «Схвалити». Це запис у застосунку, YouTube не зміниться.</p><Row><button type="button" className={button} disabled={busy} onClick={() => void go({ to: "draft" })}>Повернути в чернетки</button></Row></>}
      {a.status === "deferred" && <Row><button type="button" className={mainButton} disabled={busy} onClick={() => void go({ to: "draft" })}>Повернутися до рішення</button></Row>}
      {a.status === "approved" && chosen && <Observed a={a} text={summaryOf(chosen.content)} busy={busy} onSave={evidence => void go({ to: "observed", evidence })} />}
      {a.status === "observed" && <Evaluate a={a} busy={busy} onSave={value => void go({ to: "evaluated", result: value })} />}
      {a.status === "evaluated" && a.result && <><p>Підсумок: <b>{VERDICT[a.result.verdict].toLowerCase()}</b>. {a.result.note}</p>{notes.map(n => <Note key={n} tone="warn" title="Це не доказ">{n}</Note>)}<Row><button type="button" className={mainButton} disabled={busy} onClick={() => void go({ to: "closed" })}>Завершити</button></Row></>}
      {(a.status === "draft" || a.status === "in_review") && (form === "rejected" || form === "deferred" ? <Refuse key={form} later={form === "deferred"} busy={busy} onCancel={() => setForm("")} onSave={(reason, dueAt) => void go(dueAt ? { to: "deferred", reason, dueAt } : { to: "rejected", reason })} />
        : <Row><button type="button" className={button} disabled={busy} onClick={() => setForm("deferred")}>Відкласти</button><button type="button" className={dangerButton} disabled={busy} onClick={() => setForm("rejected")}>Відхилити</button></Row>)}
    </section>}
  </div>;
}
const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-3">{children}</div>;
const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => <label className="flex min-h-11 items-center gap-3 text-sm font-bold"><input type="checkbox" className="size-5 shrink-0" checked={checked} onChange={e => onChange(e.target.checked)} />{children}</label>;

function Refuse({ later, busy, onSave, onCancel }: { later: boolean; busy: boolean; onSave: (reason: string, dueAt?: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState(""), [due, setDue] = useState(""), tomorrow = useState(() => new Date(Date.now() + 864e5).toISOString().slice(0, 10))[0];
  return <form className="grid grid-cols-1 gap-3 border-t border-p-line pt-3" onSubmit={e => { e.preventDefault(); onSave(reason, later ? due : undefined); }}>
    <Field label={later ? "Чому відкладаємо" : "Чому відхиляємо"}><textarea autoFocus className={area} required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></Field>
    {later && <Field label="Повернутися"><input type="date" className={field} required min={tomorrow} value={due} onChange={e => setDue(e.target.value)} /></Field>}
    <Row><button className={later ? mainButton : dangerButton} disabled={busy || !reason.trim() || (later && !due)}>{later ? "Відкласти" : "Відхилити"}</button><button type="button" className={button} onClick={onCancel}>Скасувати</button></Row>
  </form>;
}

function Observed({ a, text, busy, onSave }: { a: Action; text: string; busy: boolean; onSave: (e: NonNullable<Action["evidence"]>) => void }) {
  const studio = `https://studio.youtube.com/video/${a.videoId}/edit`, today = useState(() => new Date().toISOString().slice(0, 10))[0];
  const [day, setDay] = useState(today), [url, setUrl] = useState(`https://www.youtube.com/watch?v=${a.videoId}`), [mixed, setMixed] = useState(false), [note, setNote] = useState("");
  return <form className="grid grid-cols-1 gap-3" onSubmit={e => { e.preventDefault(); onSave({ day, url, mixed, ...(note.trim() ? { note } : {}) }); }}>
    <p className="text-sm">Застосунок сам нічого не змінює. Відкрий відео в Studio, постав схвалене й повернися сюди.</p>
    <p className="rounded-xl border border-p-line p-3">{text}</p>
    <p><a href={studio} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Відкрити в YouTube Studio ↗</a></p>
    <Field label="Коли змінено"><input type="date" className={field} required max={today} value={day} onChange={e => setDay(e.target.value)} /></Field>
    <Field label="Де це видно"><input type="url" className={field} required maxLength={500} value={url} onChange={e => setUrl(e.target.value)} /></Field>
    <Check checked={mixed} onChange={setMixed}>Водночас змінено ще щось у цьому відео</Check>
    <Field label="Нотатка, якщо треба"><input className={field} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></Field>
    <Row><button className={mainButton} disabled={busy || !day}>Я вже змінив це на YouTube</button></Row>
  </form>;
}

function Evaluate({ a, busy, onSave }: { a: Action; busy: boolean; onSave: (r: Result) => void }) {
  const [verdict, setVerdict] = useState<Result["verdict"]>("unclear"), [note, setNote] = useState(""), [fewData, setFew] = useState(false);
  return <form className="grid grid-cols-1 gap-3" onSubmit={e => { e.preventDefault(); onSave({ verdict, note, fewData }); }}>
    <p className="text-sm">Змінено {dayName(a.evidence!.day)}. Порівняй {a.plan.days} повних днів до і {a.plan.days} після. Це опис, а не доказ: на числа впливають і свята, і інші відео.</p>
    {doubts(a.evidence!.mixed, null).map(n => <Note key={n} tone="warn" title="Змішані зміни">{n}</Note>)}
    <Field label="Висновок"><select className={field} value={verdict} onChange={e => setVerdict(e.target.value as Result["verdict"])}>{Object.entries(VERDICT).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
    <Field label="Що видно з чисел"><textarea className={area} required maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></Field>
    <Check checked={fewData} onChange={setFew}>Показів або переглядів було мало</Check>
    <Row><button className={mainButton} disabled={busy || !note.trim()}>Записати підсумок</button></Row>
  </form>;
}
