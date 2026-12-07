"use client";
import { useState } from "react";
import { schoolToday, type SchoolEntryView } from "@/lib/eschool";
import { homeworkCutoff, homeworkFeed, schoolEntryDay } from "@/lib/homework-feed";
import { SchoolCard } from "./SchoolCard";

/** Homework whose deadline has passed and that is not marked «Виконано» (parent view), latest first. */
export function schoolOverdue(entries: readonly SchoolEntryView[], today = schoolToday()) {
  return homeworkFeed(entries, today).overdue;
}

/** D-166: the separate «Прострочені» tab. This month first; older months only on request. */
export function SchoolOverdue({ entries, subjects }: { entries: SchoolEntryView[]; subjects: { id: string; name: string }[] }) {
  const [older, setOlder] = useState(false);
  const overdue = schoolOverdue(entries); const cutoff = homeworkCutoff();
  const recent = overdue.filter(item => schoolEntryDay(item) >= cutoff); const hidden = overdue.length - recent.length;
  if (!overdue.length) return <p className="rounded-2xl border border-p-line bg-p-surface p-5 text-sm">🎉 Прострочених домашніх завдань немає.</p>;
  const shown = older ? overdue : recent;
  return <section className="space-y-3">
    <p className="max-w-3xl text-sm text-p-muted">Термін минув, а завдання ще не позначено «Виконано». Якщо дитина вже здала роботу, змініть статус у картці, і вона зникне з цього списку.</p>
    {!shown.length && <p className="rounded-2xl border border-p-line bg-p-surface p-5 text-sm">Цього місяця прострочених завдань немає.</p>}
    <div className="grid gap-4 lg:grid-cols-2">{shown.map(item => <SchoolCard key={item.id} item={item} parent subjects={subjects} />)}</div>
    {hidden > 0 && <button type="button" onClick={() => setOlder(!older)} className="min-h-11 rounded-xl border border-p-line px-4 text-sm font-bold">{older ? "Сховати минулі місяці" : `Показати минулі місяці (${hidden})`}</button>}
  </section>;
}
