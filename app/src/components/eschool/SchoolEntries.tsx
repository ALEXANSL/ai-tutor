"use client";
import { SchoolHomeworkList } from "./SchoolHomeworkList";
import { SchoolSchedule } from "./SchoolSchedule";
import { SchoolMonth } from "./SchoolMonth";
import { SchoolOverdue, schoolOverdue } from "./SchoolOverdue";
import { homeworkCutoff, schoolEntryDay } from "@/lib/homework-feed";
import { useState } from "react";
import { type SchoolEntryView } from "@/lib/eschool";
export type Mode = "week" | "month" | "list" | "overdue";
export function SchoolEntries(props: { entries: SchoolEntryView[]; parent?: boolean; subjects?: { id: string; name: string }[]; limited?: boolean; initialMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(props.initialMode ?? "week");
  const [date, setDate] = useState<string | undefined>(undefined);
  const parent = props.parent ?? false;
  // The badge counts this month only: older overdue homework is behind a button inside the tab.
  const overdue = parent ? schoolOverdue(props.entries).filter(item => schoolEntryDay(item) >= homeworkCutoff()).length : 0;
  const modes: [Mode, string][] = [["week", "Тиждень"], ["month", "Місяць"], ["list", "Домашні завдання"], ...(parent ? [["overdue", overdue ? `Прострочені · ${overdue}` : "Прострочені"] as [Mode, string]] : [])];
  return <section className="space-y-4"><div className={`inline-flex flex-wrap gap-1 rounded-xl border ${parent ? "border-p-line" : "border-line"} p-1`} aria-label="Вигляд щоденника">{modes.map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`min-h-11 rounded-lg px-4 text-sm font-bold ${mode === value ? parent ? "bg-p-primary text-white" : "bg-primary text-white" : value === "overdue" && overdue ? "text-orange-800" : ""}`}>{label}</button>)}</div>{props.limited && mode === "week" && <p className="text-sm">Показано 500 останніх записів.</p>}
    {mode === "week" ? <SchoolSchedule key={date ?? "today"} entries={props.entries} parent={parent} subjects={props.subjects ?? []} initialDate={date} />
      : mode === "month" ? <SchoolMonth entries={props.entries} parent={parent} onPick={day => { setDate(day); setMode("week"); }} />
        : mode === "overdue" ? <SchoolOverdue entries={props.entries} subjects={props.subjects ?? []} />
          : <SchoolHomeworkList {...props} />}</section>;
}
