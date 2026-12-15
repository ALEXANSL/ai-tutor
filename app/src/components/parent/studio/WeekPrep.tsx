"use client";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { queueSchoolWeekAction, type SchoolWeekResult } from "@/app/actions/school-week";
import { SCHOOL_WEEK_QUEUE_MAX } from "@/lib/school-week";
import { parentButton, parentInput } from "@/app/parent/ui";
import type { WeekTopicHint } from "@/lib/school-week-topics";
import { weekReturnTo, withReturnTo } from "@/lib/return-to";

/** One preparable row of the week: a diary lesson with the homework due for it,
 * or homework without a lesson that day. Serialised by the page (no secrets). */
export interface WeekPrepRow {
  key: string; date: string; lessonId: string | null; homework: { id: string; topic: string; text: string; files: number }[];
  subject: string; topic: string; time: string;
  /** D-189: groups the rows of one subject for «вибрати предмет». */
  subjectKey: string;
  /** D-189/D-194: the lesson or presentation already made for this topic (any way), with its state. */
  started: { href: string; label: string; done: boolean; stuck: boolean } | null;
  /** The lesson of this topic already in our base, if any (D-144). */
  existing: WeekTopicHint | null;
  /** The subject's book the Studio will use, e.g. підручник «…». */
  book: string | null;
  /** D-157a: this topic was already started (not suggested again). */
  prepared?: boolean;
  /** D-194: a teacher topic in one of the parent's main subjects (never pre-ticked, one button picks them). */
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
export function WeekPrep({ days, monday = null, defaultBudget = 3, budget: month = null }: { days: WeekPrepDay[]; monday?: string | null; defaultBudget?: number; budget?: { left: number; estimateUsd: number } | null }) {
  const rows = useMemo(() => days.flatMap(day => day.rows), [days]);
  // D-189 (Alex 2026-12-13): choose by subject as well as by lesson or day, and show one subject only.
  const subjects = useMemo(() => {
    const map = new Map<string, { key: string; name: string; rows: WeekPrepRow[] }>();
    for (const row of rows) { const item = map.get(row.subjectKey) ?? { key: row.subjectKey, name: row.subject, rows: [] }; item.rows.push(row); map.set(row.subjectKey, item); }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "uk"));
  }, [rows]);
  const [only, setOnly] = useState("");
  const back = (date: string) => weekReturnTo(monday, date);
  // D-194 (Alex 2026-12-15): nothing is ticked when the page opens; many subjects are not prepared at all.
  const [picked, setPicked] = useState<string[]>([]);
  const [wishes, setWishes] = useState<Record<string, string>>({});
  const [practice, setPractice] = useState<string[]>([]);
  const [fresh, setFresh] = useState<string[]>([]);
  const [commonWish, setCommonWish] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [budget, setBudget] = useState(defaultBudget);
  const [queueId, setQueueId] = useState<string | null>(null);
  const [results, setResults] = useState<SchoolWeekResult[]>([]);
  const [chosenDates, setChosenDates] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const chosen = rows.filter(row => picked.includes(row.key));
  const openRow = rows.find(row => row.key === opened) ?? null;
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
  // Bulk choices skip lessons already started, so nothing is paid for twice by accident.
  const openKeys = (list: WeekPrepRow[]) => list.filter(row => !row.prepared).map(row => row.key);
  const allKeys = openKeys(rows);
  const allPicked = allKeys.length > 0 && allKeys.every(key => picked.includes(key));
  const topicKeys = openKeys(rows.filter(row => row.lessonId && row.topic.trim().length >= 3));
  const mainKeys = openKeys(rows.filter(row => row.suggested));
  const preparedCount = rows.filter(row => row.prepared).length;
  const shownDays = only ? days.map(day => ({ ...day, rows: day.rows.filter(row => row.subjectKey === only) })).filter(day => day.rows.length) : days;

  const launch = () => start(async () => {
    setError("");
    const id = queueId ?? crypto.randomUUID(); setQueueId(id);
    const response = await queueSchoolWeekAction({
      queueId: id, budgetUsd: budget, commonWish,
      items: chosen.map(row => ({ lessonId: row.lessonId, homeworkIds: row.homework.map(item => item.id), wish: wishes[row.key] ?? "", narratedDeck: false, output: practice.includes(row.key) ? "practice" : "presentation",
        base: row.existing ? { topicId: row.existing.topicId, extend: !fresh.includes(row.key), predicted: row.existing.how === "predicted" } : null })),
    });
    if (response.status === "error") { setError(response.message); return; }
    setChosenDates(chosen.map(row => row.date));
    setResults(response.results);
    const ok = new Set(response.results.filter(r => r.status === "ok").map(r => chosen[r.index]?.key));
    setPicked(current => current.filter(key => !ok.has(key)));
    if (response.results.every(r => r.status === "ok")) setQueueId(null);
  });

  if (!rows.length) return <p className="rounded-2xl border border-dashed border-p-line p-5 text-sm text-p-muted">На цьому тижні в розкладі немає уроків чи ДЗ. Перейди до іншого тижня або онови імпорт у «Школі».</p>;
  return <div className="space-y-6">
    <section aria-label="Швидкий вибір" className="space-y-3 rounded-2xl border border-p-line bg-p-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        {mainKeys.length > 0 && <button type="button" className={`${chip} ${mainKeys.every(key => picked.includes(key)) ? "border-p-primary" : ""}`} onClick={() => toggle(mainKeys, !mainKeys.every(key => picked.includes(key)))}>{mainKeys.every(key => picked.includes(key)) ? "Прибрати основні предмети" : `Вибрати основні предмети (${mainKeys.length})`}</button>}
        {topicKeys.length > 0 && <button type="button" className={chip} onClick={() => toggle(topicKeys, !topicKeys.every(key => picked.includes(key)))}>{topicKeys.every(key => picked.includes(key)) ? "Прибрати уроки з темою" : `Лише уроки з темою від учителя (${topicKeys.length})`}</button>}
        <button type="button" className={chip} onClick={() => toggle(allKeys, !allPicked)}>{allPicked ? "Прибрати весь тиждень" : "Вибрати весь тиждень"}</button>
        {picked.length > 0 && <button type="button" className={chip} onClick={() => { setPicked([]); setQueueId(null); setNote(""); }}>Зняти всі галочки</button>}
        {note && <span role="status" className="text-sm font-bold">{note}</span>}
      </div>
      {preparedCount > 0 && <p className="text-sm text-p-muted">Уже підготовлено або готується: {preparedCount}. Такі уроки позначені й не вибираються кнопками, щоб не робити другий урок тієї самої теми.</p>}
      <div>
        <p className="mb-2 text-sm font-bold">Вибрати цілий предмет</p>
        <div className="flex flex-wrap gap-2">{subjects.map(subject => {
          const keys = openKeys(subject.rows); const on = keys.length > 0 && keys.every(key => picked.includes(key)); const count = subject.rows.filter(row => picked.includes(row.key)).length;
          return <button key={subject.key} type="button" aria-pressed={on} disabled={!keys.length} onClick={() => toggle(keys, !on)} className={`${chip} ${on ? "border-p-primary bg-p-primary text-white" : count ? "border-p-primary" : ""} disabled:opacity-50`}>{on ? "✓ " : ""}{subject.name} · {keys.length ? `${count ? `${count} з ` : ""}${subject.rows.length}` : "уже готуються"}</button>;
        })}</div>
      </div>
      <label className="block max-w-sm text-sm font-bold">Показати в списку
        <select value={only} onChange={event => setOnly(event.target.value)} className={`${parentInput} mt-1`}><option value="">Усі предмети</option>{subjects.map(subject => <option key={subject.key} value={subject.key}>{subject.name}</option>)}</select>
      </label>
    </section>
    {/* D-194 (Alex 2026-12-15): the week as day blocks, like the school diary; compact rows with a checkbox. */}
    <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">{shownDays.map(day => {
      const keys = openKeys(day.rows);
      const dayPicked = keys.length > 0 && keys.every(key => picked.includes(key));
      return <section key={day.date} id={`day-${day.date}`} aria-label={dayLabel(day.date)} className="scroll-mt-4 overflow-hidden rounded-2xl border border-p-line bg-p-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p-line bg-p-bg px-3 py-2">
          <h2 className="text-base font-bold first-letter:uppercase">{dayLabel(day.date)}</h2>
          {keys.length > 0 && <button type="button" className="min-h-11 rounded-xl px-2 text-sm font-bold text-p-primary" onClick={() => toggle(keys, !dayPicked)}>{dayPicked ? "Прибрати день" : only ? "Вибрати в цей день" : "Вибрати день"}</button>}
        </div>
        <ol className="divide-y divide-p-line">{day.rows.map(row => {
          const on = picked.includes(row.key);
          const extras = [row.homework.length ? "+ розбір ДЗ" : "", row.existing ? fresh.includes(row.key) ? "новий урок" : "розширений урок" : "", practice.includes(row.key) ? "текстова практика" : "", wishes[row.key]?.trim() ? "є побажання" : ""].filter(Boolean);
          const number = row.lessonId ? row.time.match(/^(\d+) урок/)?.[1] ?? "" : "ДЗ";
          return <li key={row.key} className={`flex min-w-0 flex-wrap items-start gap-1 ${on ? "bg-[color-mix(in_srgb,var(--p-primary)_8%,transparent)]" : ""}`}>
            <label className="flex min-h-12 min-w-12 shrink-0 cursor-pointer items-start justify-center pl-2 pt-3">
              <input type="checkbox" className="h-6 w-6" aria-label={`Додати в план: ${row.subject}${row.topic ? ` — ${row.topic}` : ""}`} checked={on} onChange={event => toggle([row.key], event.target.checked)} />
            </label>
            <button type="button" onClick={() => setOpened(row.key)} aria-label={`Деталі: ${row.subject}${row.topic ? ` — ${row.topic}` : ""}`} className="flex min-w-0 flex-1 gap-2 py-2.5 pr-3 text-left">
              <span className="w-6 shrink-0 pt-0.5 text-center text-sm font-bold text-p-muted">{number}</span>
              <span className="min-w-0 flex-1">
                <span className="block break-words font-bold leading-snug">{row.subject}</span>
                <span className={`block break-words text-sm leading-snug ${row.topic || row.homework.some(item => item.topic) ? "" : "italic text-p-muted"}`}>{row.topic || (row.homework.find(item => item.topic)?.topic ?? "Тему в щоденнику ще не вказано")}</span>
                {row.prepared && !row.started && <span className="mt-1 inline-block rounded-lg bg-p-bg px-2 py-0.5 text-xs font-bold">Уже готується або готово</span>}
                {extras.length > 0 && <span className="mt-1 block text-xs text-p-muted">{extras.join(" · ")}</span>}
              </span>
              <span aria-hidden="true" className="shrink-0 self-center text-lg text-p-muted">›</span>
            </button>
            {row.started && <Link href={withReturnTo(row.started.href, back(row.date))} className={`mx-3 mb-2 ml-14 inline-flex min-h-11 basis-full items-center justify-center rounded-xl px-3 text-sm font-bold ${row.started.done ? "bg-p-primary text-white" : row.started.stuck ? "border border-p-danger text-p-danger" : "border border-p-primary text-p-primary"}`}>{row.started.done ? "✓ " : row.started.stuck ? "⚠ " : "⏳ "}{row.started.label} ›</Link>}
          </li>;
        })}</ol>
      </section>;
    })}</div>

    {openRow && <RowDialog row={openRow} onClose={() => setOpened(null)}>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-p-line p-3 font-bold">
        <input type="checkbox" className="h-6 w-6" checked={picked.includes(openRow.key)} onChange={event => toggle([openRow.key], event.target.checked)} />У плані підготовки
      </label>
      {openRow.prepared && <p role="note" className="rounded-xl border border-p-line p-3 text-sm"><span className="font-bold">Ця тема вже підготовлена або готується.</span> Галочку став лише тоді, коли справді потрібен ще один, інший урок.{openRow.started && <> <Link href={withReturnTo(openRow.started.href, back(openRow.date))} className="font-bold text-p-primary">Відкрити наявний ›</Link></>}</p>}
      {openRow.homework.length > 0 && <ul className="space-y-1 text-sm">{openRow.homework.map(item => <li key={item.id} className="whitespace-pre-wrap break-words"><span className="font-bold">ДЗ{item.topic ? ` · ${item.topic}` : ""}: </span>{item.text || "текст завдання не вказано"}{item.files > 0 && <span className="block text-xs text-p-muted">Файлів учителя: {item.files} (у застосунок не імпортуються, ШІ спиратиметься на тему й параграф)</span>}</li>)}</ul>}
      {openRow.lessonId && (openRow.existing
        ? <div className="space-y-2 text-sm">
          <p><span className="font-bold">У базі вже є урок: </span>{openRow.existing.href ? <Link href={openRow.existing.href} className="font-bold text-p-primary">{openRow.existing.title}</Link> : openRow.existing.title}<span className="block text-xs text-p-muted">Знайдено {HOW[openRow.existing.how]}.</span></p>
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1"><legend className="sr-only">Що підготувати</legend>
            <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" className="h-5 w-5" name={`mode-${openRow.key}`} checked={!fresh.includes(openRow.key)} onChange={() => { setQueueId(null); setFresh(current => current.filter(key => key !== openRow.key)); }} />Розширений урок на основі наявного</label>
            <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" className="h-5 w-5" name={`mode-${openRow.key}`} checked={fresh.includes(openRow.key)} onChange={() => { setQueueId(null); setFresh(current => [...current, openRow.key]); }} />Новий урок</label>
          </fieldset>
        </div>
        : <p className="text-xs font-bold text-p-muted">Уроку цієї теми в нашій базі не знайдено: зробимо новий.</p>)}
      <p className="text-xs font-bold text-p-muted">{openRow.book ? `База: ${openRow.book}` : "Підручника предмета в бібліотеці немає"}</p>
      {/* D-189: the former «Школа на завтра» path: one lesson in the full form, then «Назад» returns to this day. */}
      <Link href={withReturnTo(`/parent/studio/new?school=${openRow.lessonId ?? openRow.homework[0]?.id ?? ""}`, back(openRow.date))} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Підготувати лише цей урок у повній формі →</Link>
      <label className="block text-sm font-bold">Побажання до цього уроку (необов’язково)
        <textarea value={wishes[openRow.key] ?? ""} maxLength={2000} rows={3} placeholder="Напр.: більше задач на дроби, поясни через піцу" onChange={event => { setQueueId(null); setWishes(current => ({ ...current, [openRow.key]: event.target.value })); }} className={`${parentInput} mt-1`} />
      </label>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={practice.includes(openRow.key)} onChange={event => { setQueueId(null); setPractice(current => event.target.checked ? [...current, openRow.key] : current.filter(key => key !== openRow.key)); }} />Текстова практика й тести замість презентації</label>
      <button type="button" className={`${parentButton} w-full`} onClick={() => setOpened(null)}>Готово</button>
    </RowDialog>}

    {(chosen.length > 0 || results.length > 0) && <section aria-label="Черга підготовки" className="sticky bottom-3 z-10 space-y-3 rounded-2xl border border-p-line bg-p-surface p-4 shadow-lg">
      {results.length > 0 && <div role="status" className="space-y-1 text-sm">
        <p className="font-bold">Запущено: {results.filter(r => r.status === "ok").length} з {results.length}. Можна закрити сторінку: уроки готуються самі.</p>
        <ul className="space-y-1">{results.map(r => <li key={r.index} className="break-words">{r.status === "ok" ? <Link href={withReturnTo(`/parent/studio/${r.projectId}`, back(chosenDates[r.index] ?? ""))} className="font-bold text-p-primary">{r.label} →</Link> : <span>{r.label}: {r.message}</span>}</li>)}</ul>
        <button type="button" className="min-h-11 text-sm font-bold text-p-muted" onClick={() => setResults([])}>Сховати</button>
      </div>}
      {chosen.length > 0 && <>
        {/* D-189: a compact bar that does not cover the week; the queue details open on demand. */}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={pending || !budgetOk} className={parentButton} onClick={launch}>{pending ? "Запускаю…" : `Підготувати (${chosen.length})`}</button>
          {month && <span className={`text-sm ${month.estimateUsd * chosen.length > month.left ? "font-bold text-p-danger" : ""}`}>≈ ${(month.estimateUsd * chosen.length).toFixed(0)} · залишок ліміту ≈ ${month.left.toFixed(0)}</span>}
          <button type="button" className="min-h-11 text-sm font-bold text-p-muted" onClick={() => { setPicked([]); setQueueId(null); }}>Очистити</button>
        </div>
        {error && <p role="alert" className="text-sm font-bold">{error}</p>}
        <details className="text-sm"><summary className="min-h-11 cursor-pointer py-2 font-bold">Що в черзі ({chosen.length}), побажання до всіх уроків</summary>
          <div className="mt-2 space-y-3">
          <ol className="max-h-40 space-y-1 overflow-y-auto text-sm">{chosen.map(row => <li key={row.key} className="break-words">{shortLabel(row.date)} · {row.subject}{row.topic ? ` — ${row.topic}` : ""}{row.existing ? fresh.includes(row.key) ? " · новий урок" : " · розширений урок" : ""}{row.homework.length ? " + розбір ДЗ" : ""}{wishes[row.key]?.trim() ? " · є побажання" : ""}</li>)}</ol>
          <label className="block text-sm font-bold">Побажання до всіх уроків черги (необов’язково)
          <textarea value={commonWish} maxLength={2000} rows={2} placeholder="Напр.: більше прикладів з життя, наприкінці коротка самоперевірка" onChange={event => { setQueueId(null); setCommonWish(event.target.value); }} className={`${parentInput} mt-1`} />
        </label>
          {month && <p className={`text-sm ${month.estimateUsd * chosen.length > month.left ? "font-bold text-p-danger" : ""}`}>Орієнтовно ≈ ${(month.estimateUsd * chosen.length).toFixed(0)} за {chosen.length} {chosen.length === 1 ? "урок" : "уроків"}. Залишок місячного ліміту ≈ ${month.left.toFixed(0)}.{month.estimateUsd * chosen.length > month.left ? " Підготуються найближчі уроки, що вміщуються в ліміт." : ""}</p>}
          <p className="text-sm text-p-muted">Типовий формат — озвучена презентація з ілюстраціями. Для окремого пункту можна обрати текстову практику. Ліміт планування й текстових матеріалів для цієї черги — ${(budget * chosen.length).toFixed(2)}. Презентації використовують бюджет ШІ сім’ї окремо.</p>
          <details className="text-sm"><summary className="cursor-pointer font-bold">Додатково</summary>
          <label className="mt-2 block max-w-xs text-sm font-bold">Ліміт на текстову частину одного уроку, $
            <input type="number" min={0.5} max={250} step={0.5} value={budget} onChange={event => { setQueueId(null); setBudget(Number(event.target.value)); }} className={`${parentInput} mt-1`} />
          </label>
        </details>
          </div>
        </details>
      </>}
    </section>}
  </div>;
}

/** Details of one lesson in a modal: opened by tapping the card, never by the checkbox (Alex 2026-12-06). */
function RowDialog({ row, onClose, children }: { row: WeekPrepRow; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null); const title = useId();
  useEffect(() => {
    const node = dialog.current; if (!node || node.open) return;
    if (typeof node.showModal === "function") node.showModal(); else node.setAttribute("open", "");
    return () => { if (typeof node.close === "function") node.close(); };
  }, []);
  return <dialog ref={dialog} onCancel={onClose} aria-labelledby={title} className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-p-line bg-p-bg p-4 text-p-text backdrop:bg-black/60">
    <header className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="text-xs font-semibold text-p-muted">{shortLabel(row.date)}{row.time ? ` · ${row.time}` : ""}</p><h2 id={title} className="break-words text-lg font-bold">{row.subject}{row.topic ? ` — ${row.topic}` : ""}</h2></div>
      <button type="button" aria-label="Закрити" onClick={onClose} className="min-h-11 min-w-11 shrink-0 rounded-xl border border-p-line">✕</button>
    </header>
    <div className="space-y-4">{children}</div>
  </dialog>;
}
