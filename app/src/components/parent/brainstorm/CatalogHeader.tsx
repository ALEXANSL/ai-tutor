"use client";

import Link from "next/link";
import { useState } from "react";
import { updateBrainstormCatalogAction, type BrainstormResult } from "@/app/actions/brainstorm";
import { parentInput } from "@/app/parent/ui";
import { TOPICS, TOPIC_LABEL, displayTitle, isArchived, money, type BrainstormSession, type Topic } from "@/lib/brainstorm";
import { STATE_LABEL } from "./labels";

const small = "inline-flex min-h-9 items-center rounded-xl border border-p-line px-3 text-[13px] font-bold disabled:opacity-60";

/** D-168: the discussion's card — name, topic, keywords, archive — editable in place. */
export function CatalogHeader({ s, onSaved }: { s: BrainstormSession; onSaved: (s: BrainstormSession) => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(displayTitle(s));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = s.state === "running";
  const archived = isArchived(s);

  const save = async (change: { title?: string; topic?: string; archived?: boolean }) => {
    setBusy(true);
    const r: BrainstormResult = await updateBrainstormCatalogAction(s.id, change);
    setBusy(false);
    if (r.status === "ok") { onSaved(r.session); setError(null); setEditing(false); } else setError(r.message);
  };

  return (
    <section className="rounded-2xl border border-p-line bg-p-surface px-5 py-4.5">
      {editing ? (
        <form className="mb-2 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void save({ title }); }}>
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} aria-label="Назва обговорення" className={`${parentInput} min-w-0 flex-1`} />
          <button type="submit" className={small} disabled={busy}>Зберегти</button>
          <button type="button" className={small} onClick={() => { setEditing(false); setTitle(displayTitle(s)); }}>Скасувати</button>
        </form>
      ) : (
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 flex-1 text-[18px] font-bold">{displayTitle(s)}</h2>
          <button type="button" className={small} onClick={() => setEditing(true)}>✏️ Назва</button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="rounded-full bg-p-primary/15 px-2.5 py-0.5 font-bold text-p-primary" role="status">{STATE_LABEL[s.state]}</span>
        {archived ? <span className="rounded-full bg-p-bg px-2.5 py-0.5 font-bold">🗄 В архіві</span> : null}
        <span className="rounded-full bg-p-bg px-2.5 py-0.5">Раунд {s.round}{running ? ` із ${s.pauseAt}` : ""}</span>
        <span className="rounded-full bg-p-bg px-2.5 py-0.5">Витрачено {money(s.costUsd)} (ліміт сесії {money(s.costCapUsd)})</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-[13px] font-bold">
          <span className="sr-only">Тема</span>
          <select value={s.topic ?? "other"} disabled={busy} onChange={e => void save({ topic: e.target.value })} className={`${parentInput} min-h-9 w-auto py-1 text-[13px]`} aria-label="Тема">
            {TOPICS.map(t => <option key={t} value={t}>{TOPIC_LABEL[t as Topic]}</option>)}
          </select>
        </label>
        <button type="button" className={small} disabled={busy || running} onClick={() => void save({ archived: !archived })}>
          {archived ? "Повернути з архіву" : "🗄 В архів"}
        </button>
        {s.tags?.map(t => <span key={t} className="rounded-full bg-p-bg px-2 py-0.5 text-[12px] text-p-muted">#{t}</span>)}
      </div>
      {error ? <p role="alert" className="mt-2 text-[13px] font-bold text-p-danger">{error}</p> : null}

      {s.basedOn ? (
        <p className="mt-3 text-[13px] text-p-muted">
          Продовження обговорення <Link href={`/parent/brainstorm/${s.basedOn.id}`} className="font-bold text-p-primary underline">«{s.basedOn.title}»</Link>
        </p>
      ) : null}
      <p className="mt-3 mb-1 text-[12px] font-bold text-p-muted">Питання</p>
      <p className="whitespace-pre-wrap text-[15px] font-semibold">{s.question}</p>
    </section>
  );
}
