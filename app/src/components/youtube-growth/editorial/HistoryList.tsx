"use client";
import { useState } from "react";
import type { History, Kind } from "@/lib/youtube-growth/contracts";
import { ask } from "../api";
import { button, card } from "../ui";
import { STATUS } from "./words";

const EVENT: Record<History["entries"][number]["event"], string> = { link: "Зв’язок з уроком", created: "Рішення створено", step: "Стан", edited: "Рішення змінено", variant: "Новий варіант", import: "Збережено файли Studio" };

/** Read only when asked for. */
export function HistoryList({ kind, videoId, when }: { kind: Kind; videoId?: string; when: (iso: string) => string }) {
  const [entries, setEntries] = useState<History["entries"] | null>(null), [next, setNext] = useState<number | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function load(before?: number) {
    setBusy(true); setError("");
    const answer = await ask<History>(`${kind}/history?${new URLSearchParams({ ...(videoId ? { video: videoId } : {}), ...(before ? { before: String(before) } : {}) })}`); setBusy(false);
    if (!answer.ok) return setError(answer.message);
    setEntries(all => [...(before ? all ?? [] : []), ...answer.data.entries]); setNext(answer.data.next);
  }
  return <section className={`${card} grid grid-cols-1 gap-3 break-words`}><h2 className="text-lg font-bold">Історія змін</h2>
    {error && <p role="alert" className="text-sm">⚠ {error}</p>}
    {entries && (entries.length ? <ol className="grid grid-cols-1 gap-2 text-sm">{entries.map(e => <li key={e.id}><span className="text-p-muted">{when(e.at)}</span> · {EVENT[e.event]}{e.event === "step" && e.to && `: ${STATUS[e.to].toLowerCase()}`}{e.note && <span className="block">{e.note}</span>}{!videoId && e.videoId && <span className="block text-[13px] text-p-muted">Відео {e.videoId}</span>}</li>)}</ol> : <p className="text-sm text-p-muted">Змін ще не було.</p>)}
    {(!entries || next) && <div><button type="button" className={button} disabled={busy} onClick={() => void load(next ?? undefined)}>{busy ? "Завантажуємо…" : entries ? "Показати давніші" : "Показати історію"}</button></div>}
  </section>;
}
