"use client";
import { useState } from "react";
import { answerMissionAction } from "@/app/actions/lesson-hub";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { MathText } from "@/components/shared/MathText";
import type { CourseV2QuestionView } from "@/components/course-v2/QuestionCard";

interface Answer { wrong: string[]; hint?: string; done?: { correct: boolean; option: string; explanation: string } }
const TRIES = 2;

/** One question at a time: a wrong answer gives a hint and one more try; any question can be skipped. */
export function Mission({ questions, onResult, onHomework }: { questions: CourseV2QuestionView[]; onResult: (result: { right: number; total: number }) => void; onHomework?: () => void }) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const total = questions.length;
  const right = questions.filter(question => answers[question.id]?.done?.correct).length;
  const question = questions[index];

  async function choose(id: string, optionId: string) {
    const before = answers[id] ?? { wrong: [] };
    if (busy || before.done || before.wrong.includes(optionId)) return;
    setBusy(optionId); setError("");
    try {
      const result = await answerMissionAction({ questionId: id, optionId, lastTry: before.wrong.length + 1 >= TRIES });
      if (result.status === "error") { setError(result.message); return; }
      const wrong = result.correct ? before.wrong : [...before.wrong, optionId];
      setAnswers(all => ({ ...all, [id]: result.correctOptionId ? { wrong, done: { correct: result.correct, option: result.correctOptionId, explanation: result.explanation ?? "" } } : { wrong, hint: result.hint } }));
    } catch { setError("Не вдалося перевірити відповідь. Спробуй ще раз."); }
    finally { setBusy(null); }
  }
  function next() {
    setError("");
    if (index + 1 === total) onResult({ right, total });
    setIndex(index + 1);
  }

  if (!question) return <div className="flex flex-col items-center gap-4 rounded-3xl bg-surface p-6 text-center">
    <Vohnyk mood={right * 2 >= total ? "joy" : "wink"} className="h-28 w-28" />
    <h2 className="font-display text-2xl font-bold">Правильно {right} з {total}</h2>
    <p>{right === total ? "Місію виконано!" : "Можна ще раз переглянути урок або пройти місію знову."}</p>
    <div className="flex flex-wrap justify-center gap-3">
      <button type="button" onClick={() => { setAnswers({}); setIndex(0); }} className="min-h-12 rounded-full border-2 border-line px-5 font-bold">Пройти ще раз</button>
      {onHomework && <button type="button" onClick={onHomework} className="min-h-12 rounded-full bg-primary px-5 font-bold text-white">До домашньої роботи →</button>}
    </div>
  </div>;

  const answer = answers[question.id] ?? { wrong: [] };
  return <div className="space-y-5 rounded-3xl bg-surface p-4 sm:p-6">
    <div className="flex items-center gap-3">
      <span className="text-sm font-bold text-muted">Питання {index + 1} з {total}</span>
      <span className="flex flex-1 gap-1.5" aria-hidden="true">{questions.map((item, i) => <span key={item.id} className={"h-2 flex-1 rounded-full " + (i < index ? "bg-secondary" : i === index ? "bg-primary" : "bg-line")} />)}</span>
    </div>
    <h2 className="text-xl font-extrabold sm:text-2xl"><MathText text={question.displayMd} /></h2>
    <ul className="grid gap-3 sm:grid-cols-2">
      {question.options.map(option => {
        const good = answer.done?.option === option.id, bad = answer.wrong.includes(option.id);
        return <li key={option.id}><button type="button" disabled={!!busy || !!answer.done || bad} onClick={() => void choose(question.id, option.id)}
          className={"flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-bold transition active:scale-[0.98] " + (good ? "border-secondary bg-secondary/20" : bad ? "border-line bg-surface-alt opacity-60" : busy === option.id ? "border-primary bg-surface-alt" : "border-line bg-surface-alt hover:border-primary")}>
          <span className="min-w-0 flex-1"><MathText text={option.displayMd} /></span>
          {good && <span aria-label="Правильна відповідь">✓</span>}{bad && <span aria-label="Неправильно">✕</span>}
        </button></li>;
      })}
    </ul>
    <div role="status" className="empty:hidden">
      {answer.done ? <div className="flex items-start gap-3 rounded-2xl bg-surface-alt p-4"><Vohnyk mood={answer.done.correct ? "joy" : "think"} sparks={false} className="h-12 w-12 flex-none" /><div className="min-w-0"><p className="font-extrabold">{answer.done.correct ? "Правильно!" : "Ось правильна відповідь"}</p><p className="whitespace-pre-line"><MathText text={answer.done.explanation} /></p></div></div>
        : answer.hint ? <div className="flex items-start gap-3 rounded-2xl bg-sun/25 p-4"><Vohnyk mood="wink" sparks={false} className="h-12 w-12 flex-none" /><div className="min-w-0"><p className="font-extrabold">Ще не так. Є ще одна спроба.</p><p><MathText text={answer.hint} /></p></div></div> : null}
    </div>
    {error && <p role="alert" className="font-bold text-danger">{error}</p>}
    <div className="flex justify-end">
      {answer.done ? <button type="button" onClick={next} className="min-h-12 rounded-full bg-primary px-6 font-bold text-white">{index + 1 === total ? "Завершити" : "Далі →"}</button>
        : <button type="button" disabled={!!busy} onClick={next} className="min-h-12 rounded-full border-2 border-line px-5 font-bold">Пропустити</button>}
    </div>
  </div>;
}
