"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { ChangeTopicInput, Kind, Research, Topic, TopicCard, TopicStatus } from "@/lib/youtube-growth/contracts";
import { dayName } from "@/lib/youtube-growth/view";
import { ask } from "../api";
import { Field, Note, button, card, dangerButton, field, mainButton } from "../ui";

const STATUS: Record<TopicStatus, string> = { note: "Спостереження", draft: "Чернетка уроку", deferred: "Відкладено", rejected: "Відхилено" };
const area = `${field} min-h-20 py-2`, today = () => new Date().toLocaleDateString("sv-SE");
type Change<T = ChangeTopicInput> = T extends { version: number } ? Omit<T, "version"> : never;

/** Ideas for lessons, from what the parent has seen. Nothing is opened, generated or created from here. */
export function Topics({ kind, when, openId = "" }: { kind: Kind; when: (iso: string) => string; openId?: string }) {
  const [cards, setCards] = useState<TopicCard[] | null>(null), [error, setError] = useState(""), [adding, setAdding] = useState(false), [said, setSaid] = useState(""), status = useRef<HTMLDivElement>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    const answer = await ask<TopicCard[]>(`${kind}/topics`, { signal }).catch(() => null);
    if (!answer || signal?.aborted) return;
    if (answer.ok) { setCards(answer.data); setError(""); } else setError(answer.message);
  }, [kind]);
  useEffect(() => { const c = new AbortController(); void Promise.resolve().then(() => load(c.signal)); return () => c.abort(); }, [load]);
  // A report sends the parent to one idea, not just to the list.
  useEffect(() => { if (openId && cards) document.getElementById(`topic-${openId}`)?.focus(); /* once, when it opens */ }, [openId, cards === null]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error && !cards) return <Note tone="bad" title="Теми не прочиталися" action={<button type="button" className={button} onClick={() => void load()}>Спробувати ще раз</button>}>{error}</Note>;
  if (!cards) return <p role="status" aria-busy="true">Завантажуємо теми…</p>;
  const saved = (c: TopicCard, text: string) => { setCards(all => all!.some(x => x.id === c.id) ? all!.map(x => x.id === c.id ? c : x) : [c, ...all!]); setAdding(false); setSaid(text); requestAnimationFrame(() => status.current?.focus()); };
  const open = cards.filter(c => c.status === "note" || c.status === "draft"), rest = cards.filter(c => !open.includes(c));
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <p className="text-sm text-p-muted">Побачив, що шукають глядачі? Запиши, а потім опиши урок, який на це відповість. Сам урок звідси не створюється.</p>
    <div ref={status} tabIndex={-1} role="status" className="outline-none">{said && <Note tone="ok" title="Збережено">{said}</Note>}</div>
    {adding ? <ResearchForm title="Нове спостереження" onCancel={() => setAdding(false)} onSave={async (research, key) => { const a = await ask<TopicCard>(`${kind}/topics`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, research }) }); if (a.ok) saved(a.data, "Спостереження додано."); return a.ok ? null : a.message; }} />
      : <div><button type="button" className={mainButton} onClick={() => { setSaid(""); setAdding(true); }}>Записати спостереження</button></div>}
    {openId && !cards.some(c => c.id === openId) && <Note tone="warn" title="Цієї теми тут немає">Її могли записати на іншому каналі.</Note>}
    {open.length ? open.map(c => <Card key={c.id} c={c} when={when} onSaved={saved} reload={load} />) : !adding && <p className={`${card} text-sm`}>Відкритих тем ще немає.</p>}
    {rest.length > 0 && <><h2 className="text-lg font-bold">Відкладені й відхилені</h2>{rest.map(c => <Card key={c.id} c={c} when={when} onSaved={saved} reload={load} />)}</>}
  </div>;
}

function Card({ c, when, onSaved, reload }: { c: TopicCard; when: (iso: string) => string; onSaved: (c: TopicCard, text: string) => void; reload: () => Promise<void> }) {
  const [form, setForm] = useState<"" | "note" | "draft" | "deferred" | "rejected">(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { research: r, topic: t } = c, closed = c.status === "deferred" || c.status === "rejected", last = c.steps.at(-1);
  async function send(change: Change, text: string): Promise<string | null> {
    setBusy(true); setError("");
    const a = await ask<TopicCard>(`${c.kind}/topics/${c.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: c.version, ...change }) });
    setBusy(false);
    if (a.ok) { setForm(""); onSaved(a.data, text); return null; }
    // The newer card is shown, and what was typed stays in the open form.
    if (a.code === "version_conflict") await reload();
    return a.message;
  }
  const show = (f: typeof form) => { setError(""); setForm(f); };
  return <article id={`topic-${c.id}`} tabIndex={-1} className={`${card} scroll-mt-4 focus:ring-2 focus:ring-p-primary grid grid-cols-1 gap-3 break-words`}>
    <div><h3 className="text-lg font-bold">{t?.title ?? r.query}</h3><p className="text-sm"><b>{STATUS[c.status]}</b>{c.dueAt && ` до ${dayName(c.dueAt)}`}{last && <span className="text-p-muted"> · {when(last.at)}</span>}</p>{c.reason && <p className="text-sm">Причина: {c.reason}</p>}</div>
    {t && <dl className="grid grid-cols-1 gap-2 text-sm">{([["Для кого", t.audience], ["Чим відрізняється від наявних уроків", t.difference], ["Чого навчить", t.goal], ["Як перевіримо", t.check], ["Хто робить", t.owner]] as const).map(([k, v]) => <div key={k}><dt className="text-[13px] text-p-muted">{k}</dt><dd>{v}</dd></div>)}</dl>}
    <div className="text-sm"><p className="text-[13px] text-p-muted">Спостереження{t && `: «${r.query}»`}</p><p>{r.note}</p><p className="text-p-muted">{r.source}, {r.region}, {r.language === "uk" ? "українською" : "англійською"}, {dayName(r.day)}{r.estimate && " · оцінка сервісу, не дані YouTube"}</p>{r.url && <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 max-w-full items-center font-bold break-all text-p-primary">Відкрити джерело ↗</a>}</div>
    {error && <p role="alert" className="text-sm font-bold">⚠ {error}</p>}
    {form === "note" && <ResearchForm title="Змінити спостереження" first={r} onCancel={() => show("")} onSave={research => send({ to: "note", research }, "Спостереження змінено.")} />}
    {form === "draft" && <TopicForm first={t} onCancel={() => show("")} onSave={topic => send({ to: "draft", topic }, "Чернетку уроку збережено.")} />}
    {(form === "deferred" || form === "rejected") && <ReasonForm key={form} later={form === "deferred"} onCancel={() => show("")} onSave={(reason, dueAt) => send(dueAt ? { to: "deferred", reason, dueAt } : { to: "rejected", reason }, dueAt ? "Тему відкладено." : "Тему відхилено.")} />}
    {!form && <div className="flex flex-wrap gap-3">{closed ? <button type="button" className={button} disabled={busy} onClick={() => void send({ to: "open" }, "Тема знову відкрита.").then(e => setError(e ?? ""))}>Повернути</button> : <>
      <button type="button" className={t ? button : mainButton} onClick={() => show("draft")}>{t ? "Змінити чернетку" : "Описати урок"}</button>
      <button type="button" className={button} onClick={() => show("note")}>Змінити спостереження</button>
      <button type="button" className={button} onClick={() => show("deferred")}>Відкласти до дати</button>
      <button type="button" className={dangerButton} onClick={() => show("rejected")}>Відхилити</button></>}</div>}
  </article>;
}

/** Saves, or says why not and keeps what was typed. */
function useSave(run: () => Promise<string | null>) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(""); const why = await run(); if (why !== null) { setBusy(false); setError(why); } };
  return { busy, submit: (e: FormEvent) => void submit(e), alert: error && <div role="alert"><Note tone="bad" title="Не збережено">{error} Твій текст лишився у формі.</Note></div> };
}
const Buttons = ({ busy, off, label, danger, onCancel }: { busy: boolean; off?: boolean; label: string; danger?: boolean; onCancel: () => void }) => <div className="flex flex-wrap gap-3"><button className={danger ? dangerButton : mainButton} disabled={busy || off}>{busy ? "Зберігаємо…" : label}</button><button type="button" className={button} disabled={busy} onClick={onCancel}>Скасувати</button></div>;

function ResearchForm({ title, first, onSave, onCancel }: { title: string; first?: Research; onSave: (r: Research, key: string) => Promise<string | null>; onCancel: () => void }) {
  const [r, setR] = useState(() => first ? { ...first, url: first.url ?? "" } : { query: "", language: "uk" as const, region: "Україна", day: today(), source: "Пошук YouTube", url: "", note: "", estimate: false }), [key] = useState(() => crypto.randomUUID());
  const set = (p: Partial<Omit<Research, "url"> & { url: string }>) => setR(x => ({ ...x, ...p }) as typeof x), { busy, submit, alert } = useSave(() => onSave({ ...r, url: r.url.trim() || null }, key));
  return <form className={`${first ? "border-t border-p-line pt-3" : card} grid grid-cols-1 gap-3`} onSubmit={submit}><h3 className="text-lg font-bold">{title}</h3>{alert}
    <Field label="Що шукають глядачі"><input autoFocus className={field} required maxLength={200} value={r.query} onChange={e => set({ query: e.target.value })} /></Field>
    <Field label="Що ти помітив"><textarea className={area} required maxLength={1000} value={r.note} onChange={e => set({ note: e.target.value })} /></Field>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-3">
      <Field label="Де побачив"><input className={field} required maxLength={120} value={r.source} onChange={e => set({ source: e.target.value })} /></Field>
      <Field label="Країна чи регіон"><input className={field} required maxLength={60} value={r.region} onChange={e => set({ region: e.target.value })} /></Field>
      <Field label="Мова"><select className={field} value={r.language} onChange={e => set({ language: e.target.value as Research["language"] })}><option value="uk">Українська</option><option value="en">Англійська</option></select></Field>
      <Field label="Коли"><input type="date" className={field} required value={r.day} onChange={e => set({ day: e.target.value })} /></Field>
    </div>
    <Field label="Адреса сторінки, якщо є"><input type="url" className={field} maxLength={500} placeholder="https://" value={r.url} onChange={e => set({ url: e.target.value })} /></Field>
    <label className="flex min-h-11 items-center gap-3 text-sm font-bold"><input type="checkbox" className="size-5 shrink-0" checked={r.estimate} onChange={e => set({ estimate: e.target.checked })} />Числа з іншого сервісу, це його оцінка</label>
    <Buttons busy={busy} label="Зберегти" onCancel={onCancel} /></form>;
}

const TOPIC = [["title", "Тема уроку", 200], ["audience", "Для кого", 200], ["difference", "Чим відрізняється від наявних уроків", 500], ["goal", "Чого навчить", 500], ["check", "Як перевіримо, що навчило", 500], ["owner", "Хто робить", 80]] as const;
function TopicForm({ first, onSave, onCancel }: { first: Topic | null; onSave: (t: Topic) => Promise<string | null>; onCancel: () => void }) {
  const [t, setT] = useState<Topic>(first ?? { title: "", audience: "", difference: "", goal: "", check: "", owner: "" }), { busy, submit, alert } = useSave(() => onSave(t));
  return <form className="grid grid-cols-1 gap-3 border-t border-p-line pt-3" onSubmit={submit}><h3 className="text-lg font-bold">Чернетка уроку</h3>{alert}
    {TOPIC.map(([k, label, max], i) => <Field key={k} label={label}>{max === 500 ? <textarea className={area} required maxLength={max} value={t[k]} onChange={e => setT({ ...t, [k]: e.target.value })} /> : <input autoFocus={i === 0} className={field} required maxLength={max} value={t[k]} onChange={e => setT({ ...t, [k]: e.target.value })} />}</Field>)}
    <Buttons busy={busy} label="Зберегти чернетку" onCancel={onCancel} /></form>;
}

function ReasonForm({ later, onSave, onCancel }: { later: boolean; onSave: (reason: string, dueAt?: string) => Promise<string | null>; onCancel: () => void }) {
  const [reason, setReason] = useState(""), [due, setDue] = useState(""), [first] = useState(() => new Date(Date.now() + 864e5).toISOString().slice(0, 10)), { busy, submit, alert } = useSave(() => onSave(reason, later ? due : undefined));
  return <form className="grid grid-cols-1 gap-3 border-t border-p-line pt-3" onSubmit={submit}>{alert}
    <Field label={later ? "Чому відкладаємо" : "Чому відхиляємо"}><textarea autoFocus className={area} required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></Field>
    {later && <Field label="Повернутися"><input type="date" className={field} required min={first} value={due} onChange={e => setDue(e.target.value)} /></Field>}
    <Buttons busy={busy} off={!reason.trim()} danger={!later} label={later ? "Відкласти" : "Відхилити"} onCancel={onCancel} /></form>;
}
