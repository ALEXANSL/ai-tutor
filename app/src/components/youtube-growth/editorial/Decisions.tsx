"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Action, Kind } from "@/lib/youtube-growth/contracts";
import { dayName } from "@/lib/youtube-growth/view";
import { ask } from "../api";
import type { LinkTo } from "../dashboard/Videos";
import { Note, button, card } from "../ui";
import { Editor } from "./Editor";
import { HistoryList } from "./HistoryList";
import { PlanForm } from "./PlanForm";
import { FIELD, STATUS, VERDICT, isOpen, summaryOf } from "./words";

const nameOf = (a: Pick<Action, "title" | "videoId">) => a.title || `Відео ${a.videoId}`;

/** The queue of one channel, or the decision about one video. Nothing here is written to YouTube. */
export function Decisions({ kind, videoId, canManage, when, link }: { kind: Kind; videoId: string; canManage: boolean; when: (iso: string) => string; link: LinkTo }) {
  const [list, setList] = useState<Action[] | null>(null), [error, setError] = useState(""), title = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    const answer = await ask<Action[]>(`${kind}/actions`, { signal }).catch(() => null);
    if (!answer || signal?.aborted) return null;
    if (answer.ok) { setList(answer.data); setError(""); return answer.data; }
    setError(answer.message); return null;
  }, [kind]);
  useEffect(() => { const c = new AbortController(); void Promise.resolve().then(() => load(c.signal)); return () => c.abort(); }, [load]);
  useEffect(() => { if (videoId && list) title.current?.focus(); /* once, when it opens */ }, [videoId, list === null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !list) return <Note tone="bad" title="Рішення не прочиталися" action={<button type="button" className={button} onClick={() => void load()}>Спробувати ще раз</button>}>{error}</Note>;
  if (!list) return <p role="status" aria-busy="true">Завантажуємо рішення…</p>;
  const replace = (a: Action) => setList(all => [a, ...(all ?? []).filter(x => x.id !== a.id)]);

  if (videoId) {
    const mine = list.filter(a => a.videoId === videoId), open = mine.find(a => isOpen(a.status)), last = open ?? mine[0];
    return <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap gap-x-5"><a {...link({ video: "" })} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← До всіх рішень</a><a {...link({ tab: "videos" })} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Показники відео</a></div>
      <h2 ref={title} tabIndex={-1} className="text-xl font-bold break-words outline-none">{last ? nameOf(last) : "Нове рішення"}</h2>
      {open ? <Editor key={open.id} action={open} canManage={canManage} when={when} onChanged={replace} reload={async () => (await load())?.find(a => a.id === open.id) ?? null} />
        : canManage ? <PlanForm kind={kind} videoId={videoId} onSaved={replace} />
          : <p className="text-sm">Записати рішення можна, увійшовши своїм акаунтом Google, не з режиму тата.</p>}
      {mine.some(a => a !== open) && <section className={card}><h3 className="mb-2 font-bold">Попередні рішення про це відео</h3><ul className="grid grid-cols-1 gap-3">{mine.filter(a => a !== open).map(a => <Done key={a.id} a={a} when={when} />)}</ul></section>}
      <HistoryList key={list[0]?.updatedAt} kind={kind} videoId={videoId} when={when} />
    </div>;
  }
  const open = list.filter(a => isOpen(a.status)), done = list.filter(a => !isOpen(a.status));
  return <div className="grid min-w-0 grid-cols-1 gap-4">
    <p className="text-sm text-p-muted">Тут записано, що варто змінити в назві чи обкладинці й чим це закінчилося. Застосунок сам нічого на YouTube не змінює.</p>
    <section className={`${card} grid grid-cols-1 gap-3 break-words`}><h2 className="text-lg font-bold">Відкриті</h2>
      {open.length ? <ul className="grid grid-cols-1 gap-3">{open.map(a => <li key={a.id} className="border-b border-p-line pb-2 last:border-0"><a {...link({ video: a.videoId })} className="inline-flex min-h-11 items-center font-bold break-words text-p-primary">{nameOf(a)}</a><p className="text-sm">{FIELD[a.plan.field]} · {STATUS[a.status]}{a.dueAt && ` до ${dayName(a.dueAt)}`}</p><p className="text-sm text-p-muted">{a.plan.check}</p></li>)}</ul>
        : <><p className="text-sm">Відкритих рішень немає. Відкрий відео, подивись на назву й обкладинку очима глядача й запиши одну ідею.</p><div><a {...link({ tab: "videos", video: "" })} className={button}>До списку відео</a></div></>}</section>
    {done.length > 0 && <section className={`${card} break-words`}><h2 className="mb-2 text-lg font-bold">Завершені</h2><ul className="grid grid-cols-1 gap-3">{done.map(a => <Done key={a.id} a={a} when={when} name />)}</ul></section>}
    <HistoryList key={list[0]?.updatedAt} kind={kind} when={when} />
  </div>;
}

function Done({ a, when, name }: { a: Action; when: (iso: string) => string; name?: boolean }) {
  const chosen = a.variants.find(v => v.id === a.chosenId);
  return <li className="text-sm break-words">{name && <b className="block">{nameOf(a)}</b>}{FIELD[a.plan.field]} · {STATUS[a.status]} {when(a.updatedAt)}{a.result && `. Підсумок: ${VERDICT[a.result.verdict].toLowerCase()}`}{chosen && <span className="block">Вибрано: {summaryOf(chosen.content)}</span>}{(a.result?.note ?? a.reason) && <span className="block text-p-muted">{a.result?.note ?? a.reason}</span>}</li>;
}
