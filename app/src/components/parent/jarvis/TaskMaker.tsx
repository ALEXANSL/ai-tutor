"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { createTaskAction, startTaskAction, type MadeTask } from "@/app/actions/jarvis-task";
import { parentButton, parentInput } from "@/app/parent/ui";
import { SCENARIO_FORMATS, type ScenarioFormat } from "@/lib/scenario-studio";
import { MAX_TASK_TEXT, STUDIO_OF, guessTask, startCost, type Subject, type TaskGuess, type TaskKind } from "@/lib/jarvis-task";

const label = "block text-[13px] font-bold";
const field = `${parentInput} mt-1.5 font-normal`;
const quiet = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const lost = { status: "error" as const, message: "Зв’язок перервався. Спробуй ще раз, двічі нічого не створиться." };

/**
 * A task for one studio: JARVIS fills it in from the words, the parent corrects it, creates it for free and
 * starts it by a button that names the price.
 */
export function TaskMaker({ kind, onKind, text, subjects, onCreated }: { kind: TaskKind; onKind: (kind: TaskKind) => void; text: string; subjects: readonly Subject[]; onCreated?: () => void }) {
  // Only what the parent changed himself; the rest follows his words.
  const [own, setOwn] = useState<Partial<TaskGuess>>({});
  const [made, setMade] = useState<MadeTask | null>(null);
  const [id, setId] = useState<{ key: string; id: string } | null>(null);
  const [error, setError] = useState("");
  const [launching, setLaunching] = useState(false);
  const [pending, start] = useTransition();
  const t = { ...guessTask(kind, text, subjects), ...own };
  const change = <K extends keyof TaskGuess>(key: K, value: TaskGuess[K]) => { setError(""); setOwn(o => ({ ...o, [key]: value })); };
  const ready = text.trim().length > 2 && t.title.trim().length > 0 && Number.isInteger(t.count) && t.count > 0;

  const create = () => start(async () => {
    setError("");
    const body = { ...t, kind, text: text.trim() }, key = JSON.stringify(body);
    // The same words after a lost answer keep their id, so the server finds the task it already made.
    const use = id?.key === key ? id : { key, id: crypto.randomUUID() };
    setId(use);
    const r = await createTaskAction({ ...body, id: use.id }).catch(() => lost);
    if (r.status === "error") { setError(r.message); return; }
    setMade(r.task); setOwn({}); onCreated?.();
  });
  const launch = async (task: MadeTask) => {
    setError(""); setLaunching(true);
    const r = await startTaskAction(task.kind, task.id).catch(() => lost);
    if (r.status === "error") { setError(r.message); setLaunching(false); return; }
    window.location.assign(r.href);
  };

  if (made) {
    const cost = startCost(made.kind, made.count);
    return (
      <section aria-label="Завдання створено" className="space-y-3">
        <div role="status">
          <p className="text-[13px] font-bold text-p-success">✓ Створено: {STUDIO_OF[made.kind].name}</p>
          <p className="text-[17px] font-bold wrap-anywhere">{made.title}</p>
          <p className="text-[14px] text-p-muted">{cost.note} Поки не запустиш, нічого не витрачається.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={parentButton} disabled={launching} onClick={() => void launch(made)}>{launching ? "Запускаю…" : cost.button}</button>
          <Link href={made.href} className={quiet}>Відкрити й доповнити</Link>
          <button type="button" className="min-h-11 px-2 text-[14px] font-bold text-p-primary" disabled={launching} onClick={() => { setMade(null); setError(""); }}>Ще одне завдання</button>
        </div>
        {error && <p role="alert" className="text-[14px] font-bold text-p-danger">{error}</p>}
      </section>
    );
  }
  const course = kind === "course" || kind === "adult";
  return (
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (ready && !pending) create(); }}>
      {course && <div role="group" aria-label="Для кого курс" className="flex flex-wrap gap-2">
        {([["course", "Для дитини"], ["adult", "Для дорослих"]] as const).map(([value, name]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => onKind(value)}
          className={`min-h-11 rounded-xl border px-4 text-[14px] font-bold ${kind === value ? "border-p-primary bg-p-primary text-white" : "border-p-line"}`}>{name}</button>)}
      </div>}
      <label className={label}>Назва<input value={t.title} maxLength={200} onChange={e => change("title", e.target.value)} placeholder="З’явиться з твого опису" className={field} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        {(kind === "lesson" || kind === "course") && <label className={label}>Предмет
          <select value={t.subjectId ?? ""} onChange={e => change("subjectId", e.target.value || null)} className={field}>
            <option value="">{kind === "course" ? "Окремий курс" : "Визначити за темою"}</option>
            {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>}
        {kind !== "lesson" && <label className={label}>{kind === "series" ? "Скільки відео" : "Скільки уроків"}
          <input type="number" inputMode="numeric" min={kind === "series" ? 1 : 2} max={kind === "series" ? 40 : 60} value={t.count || ""} onChange={e => change("count", Number(e.target.value))} className={field} /></label>}
        {kind === "series" && <label className={label}>Вигляд
          <select value={t.format} onChange={e => change("format", e.target.value as ScenarioFormat)} className={field}>
            {Object.entries(SCENARIO_FORMATS).map(([key, f]) => <option key={key} value={key}>{f.title}</option>)}
          </select></label>}
        {kind === "series" && <label className={label}>Хвилин на відео
          <input type="number" inputMode="numeric" min={1} max={12} value={t.minutes || ""} onChange={e => change("minutes", Number(e.target.value))} className={field} /></label>}
      </div>
      {text.length > MAX_TASK_TEXT && <p role="alert" className="text-[14px] font-bold text-p-danger">Опис задовгий: до {MAX_TASK_TEXT} символів. Довгий текст додай у самій майстерні.</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="submit" disabled={!ready || pending} className={`${parentButton} min-h-12`}>{pending ? "Створюю…" : "Створити завдання"}</button>
        <p className="min-w-0 flex-1 basis-52 text-[13px] text-p-muted">{ready ? "Безкоштовно. Ціну запуску покажу наступним кроком." : "Спершу опиши вище, що потрібно."}</p>
      </div>
      {error && <p role="alert" className="text-[14px] font-bold text-p-danger">{error}</p>}
    </form>
  );
}
