"use client";
import { useState } from "react";
import { schoolToday, type SchoolEntryView } from "@/lib/eschool";
import { schoolDateShift, schoolOccurrences, schoolWeekStart } from "@/lib/school-schedule";

const at = (date: string) => new Date(`${date}T12:00:00Z`);
const monthTitle = new Intl.DateTimeFormat("uk-UA", { month: "long", year: "numeric", timeZone: "UTC" });
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
function shiftMonth(first: string, delta: number) { const value = at(first); value.setUTCMonth(value.getUTCMonth() + delta, 1); return value.toISOString().slice(0, 10); }

/** A month of the diary: each school day shows its lessons (and how many homework tasks are due).
 * A click on a day opens that week's timetable with its cards. */
export function SchoolMonth({ entries, parent, onPick }: { entries: SchoolEntryView[]; parent: boolean; onPick: (date: string) => void }) {
  const today = schoolToday();
  const [first, setFirst] = useState(() => monthStart(today));
  const occurrences = schoolOccurrences(entries.filter(view => !view.entry.source.cancelled));
  const start = schoolWeekStart(first);
  const nextMonth = shiftMonth(first, 1);
  const cells = Array.from({ length: 42 }, (_, i) => schoolDateShift(start, i)).filter((date, i) => i < 35 || date < nextMonth);
  const border = parent ? "border-p-line" : "border-line"; const surface = parent ? "bg-p-surface" : "bg-surface"; const muted = parent ? "text-p-muted" : "text-muted";
  const button = `min-h-11 rounded-xl border ${border} px-3 text-sm font-bold`;
  return <section className="space-y-3">
    <div className={`grid grid-cols-[48px_1fr_48px] items-center gap-2 rounded-2xl border ${border} ${surface} p-3`}>
      <button type="button" aria-label="Попередній місяць" onClick={() => setFirst(shiftMonth(first, -1))} className={`${button} text-lg`}>‹</button>
      <h2 className="text-center text-lg font-extrabold first-letter:uppercase" aria-live="polite">{monthTitle.format(at(first))}</h2>
      <button type="button" aria-label="Наступний місяць" onClick={() => setFirst(nextMonth)} className={`${button} text-lg`}>›</button>
    </div>
    <div role="grid" aria-label="Розклад за місяць" className="grid grid-cols-7 gap-1">
      {WEEKDAYS.map(day => <div key={day} role="columnheader" className={`p-1 text-center text-xs font-bold ${muted}`}>{day}</div>)}
      {cells.map(date => {
        const items = occurrences.filter(item => item.date === date);
        const homework = items.reduce((sum, item) => sum + item.homework.length, 0);
        const inMonth = date >= first && date < nextMonth;
        const subjects = items.map(item => (item.lesson ?? item.homework[0])!.entry.source.subject);
        return <button key={date} type="button" role="gridcell" onClick={() => onPick(date)} disabled={!items.length}
          aria-label={`${date}: уроків ${items.length}${homework ? `, ДЗ ${homework}` : ""}`}
          className={`min-h-20 min-w-0 rounded-xl border ${border} p-1.5 text-left align-top transition enabled:hover:shadow-md ${inMonth ? surface : "opacity-40"} ${date === today ? parent ? "ring-2 ring-p-primary" : "ring-2 ring-primary" : ""}`}>
          <span className="block text-sm font-bold">{at(date).getUTCDate()}</span>
          {items.length > 0 && <span className={`hidden text-[11px] leading-tight sm:line-clamp-3 ${muted}`}>{subjects.join(", ")}</span>}
          {items.length > 0 && <span className={`block text-[11px] sm:hidden ${muted}`}>{items.length} ур.</span>}
          {homework > 0 && <span className="mt-1 inline-block rounded-full bg-orange-100 px-1.5 text-[11px] font-bold text-orange-900">ДЗ {homework}</span>}
        </button>;
      })}
    </div>
    <p className={`text-xs ${muted}`}>Натисніть на день, щоб побачити картки уроків цього тижня.</p>
  </section>;
}
