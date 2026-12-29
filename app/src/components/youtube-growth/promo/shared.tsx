"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { PromoRunBase, PromoStep } from "@/lib/youtube-growth/contracts";
import { ask } from "../api";
import { Note, button, card } from "../ui";

const ORDER: PromoStep[] = ["research", "strategy", "editing", "review", "fix", "recheck"], POLL_MS = 6000;
const FAILED = { budget: "Місячний ліміт на ШІ вичерпано. Збільш його в «Налаштуваннях» або зачекай до нового місяця.", money: "У провайдера ШІ закінчилися гроші на рахунку. Поповни його й запусти команду знову.", limit: "Уже дослідження коштувало 1 $ або більше, тому далі команда не пішла. Наступний запуск почнеться спочатку.", failed: "ШІ-сервіс не відповів. Запусти команду ще раз трохи пізніше." };
const CHECK = {
  passed: ["ok", "Перевірено", "Рецензент не має серйозних зауважень."], fixed: ["warn", "Виправлено, але не перевірено вдруге", "Команда врахувала зауваження рецензента. Прочитай усе перед використанням."],
  open: ["warn", "Є зауваження", "Рецензент знайшов те, що команда не змогла виправити сама."], none: ["warn", "Не перевірено", "Рецензент не спрацював або витрати дійшли до 1 $. Прочитай усе уважно."],
} as const;
export const usd = (n: number) => `${n.toLocaleString("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

/** Reads the team's runs, watches the one that works, and sends the parent's taps. */
export function useTeam<T extends { latest: PromoRunBase | null }>(path: string) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(""), [said, setSaid] = useState(""), status = useRef<HTMLDivElement>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    const a = await ask<T>(path, { signal }).catch(() => null);
    if (!a || signal?.aborted) return;
    if (a.ok) { setData(a.data); setError(""); } else setError(a.message);
  }, [path]);
  useEffect(() => { const c = new AbortController(); void Promise.resolve().then(() => load(c.signal)); return () => c.abort(); }, [load]);
  const working = data?.latest?.state === "working";
  useEffect(() => {
    if (!working) return;
    const c = new AbortController(), timer = setInterval(() => { if (!document.hidden) void load(c.signal); }, POLL_MS);
    return () => { clearInterval(timer); c.abort(); };
  }, [working, load]);
  async function post<R>(to: string, body: object, name: string): Promise<R | null> {
    setBusy(name); setError(""); setSaid("");
    const a = await ask<R>(to, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy("");
    if (a?.ok) return a.data;
    setError(a?.message ?? "Немає зв’язку із застосунком."); if (a?.code === "already_running") void load();
    return null;
  }
  async function send(to: string, body: object, name: string, text: string) {
    const next = await post<T>(to, body, name);
    if (next) { setData(next); setSaid(text); requestAnimationFrame(() => status.current?.focus()); }
  }
  return { data, error, busy, said, status, working, load, post, send };
}

export function Loading({ error, retry }: { error: string; retry: () => void }) {
  return error ? <Note tone="bad" title="Розділ не прочитався" action={<button type="button" className={button} onClick={retry}>Спробувати ще раз</button>}>{error}</Note> : <p role="status" aria-busy="true">Завантажуємо…</p>;
}
export function Failed({ run }: { run: PromoRunBase | null }) {
  return run?.state === "failed" ? <Note tone="bad" title="Команда не закінчила роботу">{FAILED[run.error ?? "failed"]}{run.spentUsd > 0 && ` Уже витрачено ${usd(run.spentUsd)}.`}</Note> : null;
}
export function Checked({ run }: { run: PromoRunBase }) {
  const [tone, title, text] = CHECK[run.check ?? "none"];
  return <><Note tone={tone} title={title}>{run.report || text}</Note>
    {run.remarks.length > 0 && <details className={card}><summary className="min-h-11 cursor-pointer content-center font-bold">Зауваження: {run.remarks.length}</summary><ul className="mt-2 grid list-disc gap-1 pl-5 text-sm">{run.remarks.map((r, i) => <li key={i}>{r}</li>)}</ul></details>}</>;
}
export function Sources({ run }: { run: PromoRunBase }) {
  return run.sources.length > 0 && <details className={card}><summary className="min-h-11 cursor-pointer content-center font-bold">Джерела дослідження: {run.sources.length}</summary><ul className="mt-2 grid gap-1">{run.sources.map(s => <li key={s.url}><Out url={s.url}>{s.title || s.url}</Out></li>)}</ul></details>;
}
/** Steps the run always goes through are listed from the start, the corrections only once they happen. */
export function Progress({ run, names }: { run: PromoRunBase; names: Partial<Record<PromoStep, string>> }) {
  const now = ORDER.indexOf(run.step), steps = ORDER.filter((s, i) => names[s] && (i < 4 || i <= now));
  return <section className={card} aria-label="Робота команди"><h2 className="text-lg font-bold">Команда працює</h2>
    <p role="status" className="text-sm">{names[run.step]}. Сторінку можна закрити, робота триватиме.</p>
    <ol className="mt-3 grid gap-2 text-sm">{steps.map(s => { const i = ORDER.indexOf(s); return <li key={s} aria-current={i === now ? "step" : undefined} className={i === now ? "font-bold" : i > now ? "text-p-muted" : ""}><span aria-hidden="true">{i < now ? "✓" : i === now ? "●" : "○"}</span> {names[s]}{i < now && <span className="sr-only"> (зроблено)</span>}</li>; })}</ol>
    {run.spentUsd > 0 && <p className="mt-3 text-[13px] text-p-muted">Витрачено {usd(run.spentUsd)}.</p>}
  </section>;
}
export const Out = ({ url, children }: { url: string; children: ReactNode }) => <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 max-w-full items-center text-sm font-bold break-all text-p-primary">{children} ↗</a>;
