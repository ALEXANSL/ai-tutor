"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { queueSchoolWeekAction, type SchoolWeekResult } from "@/app/actions/school-week";
import { SCHOOL_WEEK_QUEUE_MAX } from "@/lib/school-week";
import { parentButton, parentInput } from "@/app/parent/ui";
import type { WeekTopicHint } from "@/lib/school-week-topics";

/** One preparable row of the week: a diary lesson with the homework due for it,
 * or homework without a lesson that day. Serialised by the page (no secrets). */
export interface WeekPrepRow {
  key: string; date: string; lessonId: string | null; homework: { id: string; topic: string; text: string; files: number }[];
  subject: string; topic: string; time: string;
  /** The lesson of this topic already in our base, if any (D-144). */
  existing: WeekTopicHint | null;
  /** The subject's book the Studio will use, e.g. підручник «…». */
  book: string | null;
  /** D-157a: this topic was already started (not suggested again). */
  prepared?: boolean;
  /** D-157a: pre-ticked — a teacher topic in a subject the parent wants prepared. */
  suggested?: boolean;
}
const HOW: Record<WeekTopicHint["how"], string> = { linked: "прив’язано у «Школі»", matched: "за темою зі щоденника", homework: "за темою й параграфом ДЗ", predicted: "тему в щоденнику не вказано, наступний урок після останньої відомої теми" };
export interface WeekPrepDay { date: string; rows: WeekPrepRow[] }

const dayLabel = (date: string) => new Intl.DateTimeFormat("uk-UA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const shortLabel = (date: string) => new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const chip = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";

/** D-144: «Підготовка на тиждень» — pick lessons of the synced week, add a wish
 * to each, review the queue and launch it once. Nothing is spent before the
 * launch button; every item then runs on its own as a Studio project. */
export function WeekPrep({ days, defaultBudget = 3, budget: month = null }: { days: WeekPrepDay[]; defaultBudget?: number; budget?: { left: number; estimateUsd: number } | null }) {
  const rows = useMemo(() => days.flatMap(day => day.rows), [days]);
  const [picked, setPicked] = useState<string[]>(() => rows.filter(row => row.suggested).map(row => row.key).slice(0, SCHOOL_WEEK_QUEUE_MAX));
  const [wishes, setWishes] = useState<Record<string, string>>({});
  const [practice, setPractice] = useState<string[]>([]);
  const [fresh, setFresh] = useState<string[]>([]);
  const [commonWish, setCommonWish] = useState("");
  const [budget, setBudget] = useState(defaultBudget);
  const [queueId, setQueueId] = useState<string | null>(null);
  const [results, setResults] = useState<SchoolWeekResult[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const chosen = rows.filter(row => picked.includes(row.key));
  const budgetOk = Number.isFinite(budget) && budget >= 0.5 && budget <= 250;

  const toggle = (keys: string[], on: boolean) => {
    setQueueId(null);
    if (!on) { setPicked(current => current.filter(key => !keys.includes(key))); setNote(""); return; }
    // Computed from this render's selection so the state updater stays pure.
    const fresh = keys.filter(key => !picked.includes(key));
    const room = Math.max(0, SCHOOL_WEEK_QUEUE_MAX - picked.length);
    setNote(fresh.length > room ? `Не влізло ${fresh.length - room}: у черзі максимум ${SCHOOL_WEEK_QUEUE_MAX}.` : "");
    setPicked([...picked, ...fresh.slice(0, room)]);
  };
  const allKeys = rows.map(row => row.key);
  const allPicked = allKeys.length > 0 && allKeys.every(key => picked.includes(key));

  const launch = () => start(async () => {
    setError("");
    const id = queueId ?? crypto.randomUUID(); setQueueId(id);
    const response = await queueSchoolWeekAction({
      queueId: id, budgetUsd: budget, commonWish,
      items: chosen.map(row => ({ lessonId: row.lessonId, homeworkIds: row.homework.map(item => item.id), wish: wishes[row.key] ?? "", narratedDeck: false, output: practice.includes(row.key) ? "practice" : "presentation",
        base: row.existing ? { topicId: row.existing.topicId, extend: !fresh.includes(row.key), predicted: row.existing.how === "predicted" } : null })),
    });
    if (response.status === "error") { setError(response.message); return; }
    setResults(response.results);
    const ok = new Set(response.results.filter(r => r.status === "ok").map(r => chosen[r.index]?.key));
    setPicked(current => current.filter(key => !ok.has(key)));
    if (response.results.every(r => r.status === "ok")) setQueueId(null);
  });

  if (!rows.length) return <p className="rounded-2xl border border-dashed border-p-line p-5 text-sm text-p-muted">На цьому тижні в розкладі немає уроків чи ДЗ. Перейди до іншого тижня або онови імпорт у «Школі».</p>;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={chip} onClick={() => toggle(allKeys, !allPicked)}>{allPicked ? "Прибрати весь тиждень" : "Вибрати весь тиждень"}</button>
      {note && <span role="status" className="text-sm font-bold">{note}</span>}
    </div>
    {days.map(day => {
      const keys = day.rows.map(row => row.key);
      const dayPicked = keys.every(key => picked.includes(key));
      return <section key={day.date} aria-label={dayLabel(day.date)} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold first-letter:uppercase">{dayLabel(day.date)}</h2>
          <button type="button" className={chip} onClick={() => toggle(keys, !dayPicked)}>{dayPicked ? "Прибрати день" : "Вибрати весь день"}</button>
        </div>
        <ol className="space-y-3">{day.rows.map(row => {
          const on = picked.includes(row.key);
          return <li key={row.key} className={`min-w-0 space-y-3 rounded-2xl border bg-p-surface p-4 ${on ? "border-p-primary" : "border-p-line"}`}>
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={on} onChange={event => toggle([row.key], event.target.checked)} />
              <span className="min-w-0 flex-1">
                {row.prepared && <span className="mb-1 inline-block rounded-lg bg-p-bg px-2 py-0.5 text-xs font-bold">Уже готується або готово</span>}
                <span className="block text-xs font-semibold text-p-muted">{row.lessonId ? row.time || "Урок" : "ДЗ без уроку в цей день"}</span>
                <span className="block break-words text-lg font-bold">{row.subject}</span>
                {row.topic && <span className="block break-words text-sm">{row.topic}</span>}
              </span>
            </label>
            {row.homework.length > 0 && <ul className="space-y-1 pl-8 text-sm">{row.homework.map(item => <li key={item.id} className="whitespace-pre-wrap break-words"><span className="font-bold">ДЗ{item.topic ? ` · ${item.topic}` : ""}: </span><span className="line-clamp-4">{item.text || "текст завдання не вказано"}</span>{item.files > 0 && <span className="block text-xs text-p-muted">Файлів учителя: {item.files} (у застосунок не імпортуються, ШІ спиратиметься на тему й параграф)</span>}</li>)}</ul>}
            {row.lessonId && !row.topic && !row.homework.some(item => item.topic) && <p className="pl-8 text-sm text-p-muted">Тему в щоденнику ще не вказано.</p>}
            {row.lessonId && (row.existing
              ? <div className="space-y-2 pl-8 text-sm">
                <p><span className="font-bold">У базі вже є урок: </span>{row.existing.href ? <Link href={row.existing.href} className="font-bold text-p-primary">{row.existing.title}</Link> : row.existing.title}<span className="block text-xs text-p-muted">Знайдено {HOW[row.existing.how]}.</span></p>
                <fieldset className="flex flex-wrap gap-x-4 gap-y-1"><legend className="sr-only">Що підготувати</legend>
                  <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" className="h-5 w-5" name={`mode-${row.key}`} checked={!fresh.includes(row.key)} onChange={() => { setQueueId(null); setFresh(current => current.filter(key => key !== row.key)); }} />Розширений урок на основі наявного</label>
                  <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" className="h-5 w-5" name={`mode-${row.key}`} checked={fresh.includes(row.key)} onChange={() => { setQueueId(null); setFresh(current => [...current, row.key]); }} />Новий урок</label>
                </fieldset>
              </div>
              : <p className="pl-8 text-xs font-bold text-p-muted">Уроку цієї теми в нашій базі не знайдено: зробимо новий.</p>)}
            <p className="pl-8 text-xs font-bold text-p-muted">{row.book ? `База: ${row.book}` : "Підручника предмета в бібліотеці немає"}</p>
            {on && <div className="space-y-2 pl-8">
              <label className="block text-sm font-bold">Побажання до цього уроку (необов’язково)
                <textarea value={wishes[row.key] ?? ""} maxLength={2000} rows={2} placeholder="Напр.: більше задач на дроби, поясни через піцу" onChange={event => { setQueueId(null); setWishes(current => ({ ...current, [row.key]: event.target.value })); }} className={`${parentInput} mt-1`} />
              </label>
              <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={practice.includes(row.key)} onChange={event => { setQueueId(null); setPractice(current => event.target.checked ? [...current, row.key] : current.filter(key => key !== row.key)); }} />Текстова практика й тести замість презентації</label>
            </div>}
          </li>;
        })}</ol>
      </section>;
    })}

    {(chosen.length > 0 || results.length > 0) && <section aria-label="Черга підготовки" className="sticky bottom-3 z-10 space-y-3 rounded-2xl border border-p-line bg-p-surface p-4 shadow-lg">
      {results.length > 0 && <div role="status" className="space-y-1 text-sm">
        <p className="font-bold">Запущено: {results.filter(r => r.status === "ok").length} з {results.length}. Можна закрити сторінку: уроки готуються самі.</p>
        <ul className="space-y-1">{results.map(r => <li key={r.index} className="break-words">{r.status === "ok" ? <Link href={`/parent/studio/${r.projectId}`} className="font-bold text-p-primary">{r.label} →</Link> : <span>{r.label}: {r.message}</span>}</li>)}</ul>
        <button type="button" className="min-h-11 text-sm font-bold text-p-muted" onClick={() => setResults([])}>Сховати</button>
      </div>}
      {chosen.length > 0 && <>
        <p className="font-bold">У черзі: {chosen.length}</p>
        <ol className="max-h-40 space-y-1 overflow-y-auto text-sm">{chosen.map(row => <li key={row.key} className="break-words">{shortLabel(row.date)} · {row.subject}{row.topic ? ` — ${row.topic}` : ""}{row.existing ? fresh.includes(row.key) ? " · новий урок" : " · розширений урок" : ""}{row.homework.length ? " + розбір ДЗ" : ""}{wishes[row.key]?.trim() ? " · є побажання" : ""}</li>)}</ol>
        <label className="block text-sm font-bold">Побажання до всіх уроків черги (необов’язково)
          <textarea value={commonWish} maxLength={2000} rows={2} placeholder="Напр.: більше прикладів з життя, наприкінці коротка самоперевірка" onChange={event => { setQueueId(null); setCommonWish(event.target.value); }} className={`${parentInput} mt-1`} />
        </label>
        {month && <p className={`text-sm ${month.estimateUsd * chosen.length > month.left ? "font-bold text-p-danger" : ""}`}>Орієнтовно ≈ ${(month.estimateUsd * chosen.length).toFixed(0)} за {chosen.length} {chosen.length === 1 ? "урок" : "уроків"}. Залишок місячного ліміту ≈ ${month.left.toFixed(0)}.{month.estimateUsd * chosen.length > month.left ? " Підготуються найближчі уроки, що вміщуються в ліміт." : ""}</p>}
        <details className="text-sm"><summary className="cursor-pointer font-bold">Додатково</summary>
          <label className="mt-2 block max-w-xs text-sm font-bold">Ліміт на текстову частину одного уроку, $
            <input type="number" min={0.5} max={250} step={0.5} value={budget} onChange={event => { setQueueId(null); setBudget(Number(event.target.value)); }} className={`${parentInput} mt-1`} />
          </label>
        </details>
        <p className="text-sm text-p-muted">Типовий формат — озвучена презентація з ілюстраціями. Для окремого пункту можна обрати текстову практику. Ліміт планування й текстових матеріалів для цієї черги — ${(budget * chosen.length).toFixed(2)}. Презентації використовують бюджет ШІ сім’ї окремо.</p>
        {error && <p role="alert" className="text-sm font-bold">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={pending || !budgetOk} className={parentButton} onClick={launch}>{pending ? "Запускаю…" : `Підготувати (${chosen.length})`}</button>
          <button type="button" className="min-h-11 text-sm font-bold text-p-muted" onClick={() => { setPicked([]); setQueueId(null); }}>Очистити</button>
        </div>
      </>}
    </section>}
  </div>;
}
