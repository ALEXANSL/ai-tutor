"use client";
import { schoolToday, type SchoolEntryView } from "@/lib/eschool";
import { SchoolCard } from "./SchoolCard";
import { schoolEntryDay } from "./SchoolHomeworkList";

/** Homework whose deadline has passed and that is not marked «Виконано» (parent view). */
export function schoolOverdue(entries: readonly SchoolEntryView[], today = schoolToday()) {
  return entries.filter(view => view.entry.source.kind === "homework" && !view.entry.source.cancelled && view.entry.status !== "done" && schoolEntryDay(view) < today)
    .sort((a, b) => schoolEntryDay(b).localeCompare(schoolEntryDay(a)));
}

export function SchoolOverdue({ entries, subjects }: { entries: SchoolEntryView[]; subjects: { id: string; name: string }[] }) {
  const overdue = schoolOverdue(entries);
  if (!overdue.length) return <p className="rounded-2xl border border-p-line bg-p-surface p-5 text-sm">🎉 Прострочених домашніх завдань немає.</p>;
  return <section className="space-y-3">
    <p className="max-w-3xl text-sm text-p-muted">Термін минув, а завдання ще не позначено «Виконано». Якщо дитина вже здала роботу, змініть статус у картці, і вона зникне з цього списку.</p>
    <div className="grid gap-4 lg:grid-cols-2">{overdue.map(item => <SchoolCard key={item.id} item={item} parent subjects={subjects} />)}</div>
  </section>;
}
