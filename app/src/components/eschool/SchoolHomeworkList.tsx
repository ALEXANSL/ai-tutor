"use client";
import { useState } from "react";
import { schoolToday, type SchoolEntryView } from "@/lib/eschool";
import { homeworkFeed, schoolEntryDay } from "@/lib/homework-feed";
import { schoolDateShift } from "@/lib/school-schedule";
import { SchoolCard } from "./SchoolCard";

const at = (date: string) => new Date(`${date}T12:00:00Z`);
const capital = (text: string) => text.replace(/^./u, character => character.toLocaleUpperCase("uk"));
const weekdayFormat = new Intl.DateTimeFormat("uk-UA", { weekday: "long", timeZone: "Europe/Kiev" });
const dayMonthFormat = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "Europe/Kiev" });

function relative(date: string, today: string) {
  if (date === today) return "Сьогодні";
  if (date === schoolDateShift(today, 1)) return "Завтра";
  if (date === schoolDateShift(today, -1)) return "Учора";
  return null;
}

/** D-166: one list of homework. Today on top, then the rest of this week,
 * then everything else by date, latest first. Overdue homework is not mixed
 * in (the parent has its own «Прострочені» tab) and nothing older than this
 * month is listed. Timetable browsing lives in «Тиждень» and «Місяць». */
export function SchoolHomeworkList({ entries, parent = false, subjects = [], limited = false }: { entries: SchoolEntryView[]; parent?: boolean; subjects?: { id: string; name: string }[]; limited?: boolean }) {
  const today = schoolToday();
  const [query, setQuery] = useState("");
  const border = parent ? "border-p-line" : "border-line"; const surface = parent ? "bg-p-surface" : "bg-surface"; const muted = parent ? "text-p-muted" : "text-muted";

  const needle = query.trim().toLocaleLowerCase("uk");
  const matches = (item: SchoolEntryView) => !needle || `${item.entry.source.subject} ${item.entry.source.topic} ${item.entry.source.text}`.toLocaleLowerCase("uk").includes(needle);
  const feed = homeworkFeed(entries, today, parent);
  const sections: [string, string, SchoolEntryView[]][] = [
    ["today", "Сьогодні", feed.today.filter(matches)],
    ["week", "Цей тиждень", feed.week.filter(matches)],
    ["later", "Інші дні", feed.later.filter(matches)],
  ];
  const days = (items: SchoolEntryView[]) => [...new Set(items.map(schoolEntryDay))];

  return <section className="space-y-6">
    <label className="block text-sm"><span className="sr-only">Пошук у домашніх завданнях</span><input type="search" aria-label="Пошук у домашніх завданнях" value={query} onChange={event => setQuery(event.target.value)} placeholder="Знайти предмет чи тему" className={`min-h-11 w-full rounded-xl border ${border} ${parent ? "bg-p-bg" : "bg-surface-alt"} px-3`} /></label>
    {limited && <p className="text-sm">Показано 500 останніх записів.</p>}
    {!entries.length ? <p className={`rounded-2xl border ${border} p-5 text-sm ${muted}`}>Щоденник ще порожній. Тато може синхронізувати теми й ДЗ з Єдиної школи.</p> : <>
      {sections.map(([key, title, items]) => (key === "today" || items.length > 0) && <section key={key} aria-label={title} className="space-y-3">
        <h2 className={`border-b ${border} pb-2 text-xl font-extrabold ${key === "today" ? parent ? "border-p-primary" : "border-primary" : ""}`}>{title}{key === "today" && <time dateTime={today} className={`ml-3 text-sm font-bold ${muted}`}>{capital(weekdayFormat.format(at(today)))}, {dayMonthFormat.format(at(today))}</time>}</h2>
        {!items.length ? <p className={`rounded-xl border border-dashed ${border} px-4 py-3 text-sm ${muted}`}>{needle ? "Нічого не знайдено." : "На сьогодні домашніх завдань немає."}</p>
          : key === "today" ? <div className="grid gap-4 lg:grid-cols-2">{items.map(item => <SchoolCard key={item.id} item={item} parent={parent} subjects={subjects} />)}</div>
            : days(items).map(day => <section key={day} aria-label={`${capital(weekdayFormat.format(at(day)))}, ${dayMonthFormat.format(at(day))}`} className="space-y-3">
              <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><h3 className="text-lg font-extrabold">{capital(weekdayFormat.format(at(day)))}</h3><time dateTime={day} className={`text-sm font-bold ${muted}`}>{dayMonthFormat.format(at(day))}</time>{relative(day, today) && <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${surface} ${muted}`}>{relative(day, today)}</span>}</header>
              <div className="grid gap-4 lg:grid-cols-2">{items.filter(item => schoolEntryDay(item) === day).map(item => <SchoolCard key={item.id} item={item} parent={parent} subjects={subjects} />)}</div>
            </section>)}
      </section>)}
      <p className={`text-xs ${muted}`}>ДЗ показано в день, до якого його треба зробити (якщо термін не вказано, у день уроку). {parent ? "Прострочені завдання зібрано в окремій вкладці «Прострочені». " : ""}Записи за минулі місяці тут не показуємо: їх видно у вкладках «Тиждень» і «Місяць».</p>
    </>}
  </section>;
}
