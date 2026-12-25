"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { askAgain, glue, QUICK_MS, trick, type Fact, type FactKey, type Question, type TrainerAnswer } from "@/lib/times-trainer";
import { FactPicture } from "./FactPicture";

const PRAISE = ["Так!", "Є!", "Точно!", "Правильно!"];
const NEXT_MS = 900;
const KEY = "min-h-14 rounded-2xl border-2 border-line bg-surface text-xl font-extrabold transition-transform active:scale-95 disabled:opacity-50";

function Prompt({ q, value }: { q: Question; value: string }) {
  const slot = <span className={`inline-flex min-w-[1.6em] justify-center rounded-xl border-b-4 px-2 ${value ? "border-primary" : "border-line text-muted"}`}>{value || "?"}</span>;
  if (q.kind === "factor") return <>{q.a} · {slot} = {q.a * q.b}</>;
  if (q.kind === "divide") return <>{q.a * q.b} : {q.a} = {slot}</>;
  return <>{q.a} · {q.b} = {slot}</>;
}

/** One round of the game. No clock on the screen, nothing to lose: a missed fact simply comes back a little later. */
export function TrainerRound({ questions, onAnswers, onFinish, onExit }: {
  questions: Question[];
  /** Answers not reported yet; called at the end, on leaving and when the page is hidden. */
  onAnswers: (answers: TrainerAnswer[], finished: boolean) => void;
  onFinish: (missed: Fact[], right: number, total: number) => void;
  onExit: () => void;
}) {
  const [queue, setQueue] = useState(questions);
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState("");
  const [state, setState] = useState<"ask" | "right" | "wrong">("ask");
  const [given, setGiven] = useState<number | null>(null);
  const [quick, setQuick] = useState(false);
  const [streak, setStreak] = useState(0);
  const [missed, setMissed] = useState<Fact[]>([]);
  const started = useRef(0);
  const counted = useRef(new Set<FactKey>());
  const unsent = useRef<TrainerAnswer[]>([]);
  const q = queue[index]!;
  const total = questions.length;
  const done = queue.slice(0, index).filter(item => !item.again).length;

  useEffect(() => { started.current = performance.now(); }, [index]);
  const report = useCallback((finished: boolean) => {
    const answers = unsent.current;
    unsent.current = [];
    if (answers.length || finished) onAnswers(answers, finished);
  }, [onAnswers]);
  useEffect(() => {
    // Leaving the tab saves what is answered; time away is not thinking time.
    const change = () => { if (document.hidden) report(false); else started.current = performance.now(); };
    document.addEventListener("visibilitychange", change);
    return () => { document.removeEventListener("visibilitychange", change); report(false); };
  }, [report]);

  const next = useCallback(() => {
    if (index + 1 >= queue.length) {
      report(true);
      onFinish(missed, total - missed.length, total);
      return;
    }
    setIndex(index + 1); setValue(""); setGiven(null); setState("ask");
  }, [index, queue.length, missed, total, onFinish, report]);

  useEffect(() => {
    if (state !== "right") return;
    const timer = setTimeout(next, NEXT_MS);
    return () => clearTimeout(timer);
  }, [state, next]);

  const answer = useCallback((number: number) => {
    if (state !== "ask") return;
    const correct = number === q.answer, ms = Math.max(0, Math.round(performance.now() - started.current));
    if (!q.again && !counted.current.has(q.fact.key)) {
      counted.current.add(q.fact.key);
      unsent.current.push({ key: q.fact.key, correct, ms: Math.min(ms, 3_600_000) });
    }
    setGiven(number); setQuick(correct && ms <= QUICK_MS); setStreak(correct ? streak + 1 : 0); setState(correct ? "right" : "wrong");
    if (!correct && !q.again) {
      if (!missed.includes(q.fact)) setMissed([...missed, q.fact]);
      const at = Math.min(index + 3, queue.length);
      setQueue([...queue.slice(0, at), askAgain(q), ...queue.slice(at)]);
    }
  }, [state, q, streak, missed, index, queue]);

  const type = useCallback((key: string) => {
    if (state !== "ask") return;
    if (key === "back") setValue(text => text.slice(0, -1));
    else if (key === "ok") { if (value) answer(Number(value)); }
    else setValue(text => (text.length < 3 ? `${text}${key}` : text));
  }, [state, value, answer]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (state === "wrong") return;
      if (q.kind === "choice") { const option = q.options[Number(event.key) - 1]; if (option !== undefined) answer(option); return; }
      if (/^\d$/.test(event.key)) type(event.key);
      else if (event.key === "Backspace") type("back");
      else if (event.key === "Enter") { event.preventDefault(); type("ok"); }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [q, state, answer, type]);

  return (
    <main className="mx-auto max-w-4xl px-4 pt-5 pb-28 sm:px-6">
      <div className="flex items-center gap-4">
        <button type="button" onClick={onExit} className="min-h-12 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">Завершити</button>
        <div className="flex flex-1 flex-wrap items-center justify-center gap-1 sm:gap-1.5 sm:pr-24" role="img" aria-label={`Зроблено ${done} з ${total}`}>
          {questions.map((_, i) => <span key={i} className={`h-3 w-3 rounded-full sm:h-3.5 sm:w-3.5 ${i < done ? "bg-sun" : i === done && !q.again ? "bg-primary" : "bg-line"}`} />)}
        </div>
      </div>

      {state === "wrong" ? (
        <section className="mt-6 rounded-3xl border-2 border-sun bg-surface p-5 sm:p-7" aria-live="assertive">
          <div className="grid items-center gap-5 min-[700px]:grid-cols-[1fr_1fr]">
            <div>
              <p className="text-sm text-muted">{given === null ? "" : `Твоя відповідь: ${given}. `}Подивись, як порахувати:</p>
              <p className="mt-2 font-display text-3xl font-bold">{q.a} · {q.b} = {q.a * q.b}</p>
              {trick(q.a, q.b).map(line => <p key={line} className="mt-2 text-base">{glue(line)}</p>)}
              {(q.kind === "factor" || q.kind === "divide") && <p className="mt-2 text-base">Тому {q.a * q.b} : {q.a} = {q.b}.</p>}
            </div>
            <FactPicture a={q.a} b={q.b} className="max-h-56 w-full" />
          </div>
          <button type="button" autoFocus onClick={next} className="mt-5 min-h-14 w-full rounded-2xl bg-primary px-6 text-base font-extrabold text-[#2b1408]">Зрозуміло, далі</button>
        </section>
      ) : (
        <div className="mt-6 grid items-center gap-6 min-[800px]:grid-cols-2">
          <section className="flex min-h-56 flex-col items-center justify-center rounded-3xl bg-[#1b1830] px-4 py-6 text-white">
            <Vohnyk mood={state === "right" ? "joy" : "think"} className={`h-20 w-20 ${state === "right" ? "trainer-pop" : ""}`} />
            <p className="mt-3 font-display text-4xl font-bold" aria-live="polite"><Prompt q={q} value={state === "right" ? String(q.answer) : value} /></p>
            <p className="mt-3 min-h-8 text-base font-bold text-[#ffc53d]" role="status">
              {state === "right" ? `${PRAISE[index % PRAISE.length]}${quick ? " ⚡ Швидко!" : ""}${streak >= 3 ? ` ✨ ${streak} поспіль` : ""}` : q.again ? "Ще раз, тепер уже легше" : ""}
            </p>
          </section>
          {q.kind === "choice" ? (
            <div className="grid grid-cols-2 gap-3">
              {q.options.map(option => (
                <button key={option} type="button" disabled={state !== "ask"} onClick={() => answer(option)}
                  className={`min-h-24 rounded-3xl border-2 text-3xl font-extrabold transition-transform active:scale-95 ${state === "right" && option === q.answer ? "border-secondary bg-secondary/20" : "border-line bg-surface"}`}>
                  {state === "right" && option === q.answer ? "✓ " : ""}{option}
                </button>
              ))}
            </div>
          ) : (
            <div className="mx-auto grid w-full max-w-sm grid-cols-3 gap-2.5">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(key => <button key={key} type="button" onClick={() => type(key)} disabled={state !== "ask"} className={KEY}>{key}</button>)}
              <button type="button" onClick={() => type("back")} disabled={state !== "ask" || !value} aria-label="Стерти" className={KEY}>⌫</button>
              <button type="button" onClick={() => type("0")} disabled={state !== "ask"} className={KEY}>0</button>
              <button type="button" onClick={() => type("ok")} disabled={state !== "ask" || !value} className="min-h-14 rounded-2xl bg-primary text-base font-extrabold text-[#2b1408] transition-transform active:scale-95 disabled:opacity-50">Готово</button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
