"use client";

import { useCallback, useEffect, useState } from "react";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { askWordAgain, type LanguageAnswer, type LanguageQuestion, type Word } from "@/lib/language-trainer";
import { KEY } from "./TrainerRound";
import { praise, RoundHead, useRound } from "./useRound";

const keyOf = (q: LanguageQuestion) => q.word.key;
const isRight = (q: LanguageQuestion, given: string) => given === (q.kind === "type" ? q.word.gap : q.word.answer);
const again = (q: LanguageQuestion) => askWordAgain(q);
const size = (text: string) => (text.length <= 13 ? "text-4xl" : text.length <= 24 ? "text-2xl" : "text-xl");

/** The word with its gap: empty, being typed or filled in. */
export function WordView({ word, value, filled = false }: { word: Word; value?: string; filled?: boolean }) {
  if (word.gap === null) return <>{filled ? word.full : word.before}</>;
  const text = filled ? word.gap : value;
  return <>{word.before}{(!filled || word.gap) && <span className={`inline-block border-b-4 text-center ${filled ? "border-primary" : `mx-0.5 min-w-[1.1em] rounded-lg px-1 ${text ? "border-primary" : "border-current opacity-80"}`}`}>{text || "?"}</span>}{word.after}</>;
}

/** D-259: one round of the spelling game. After a mistake the child sees the word written right and why. */
export function LanguageRound({ questions, onAnswers, onFinish, onExit }: {
  questions: LanguageQuestion[];
  onAnswers: (answers: LanguageAnswer[], finished: boolean) => void;
  onFinish: (missed: LanguageQuestion[], right: number, total: number) => void;
  onExit: () => void;
}) {
  const { q, index, state, given, quick, streak, total, done, answer, next } = useRound<LanguageQuestion, string, string>({ questions, keyOf, isRight, again, onAnswers, onFinish, nextMs: 1300 });
  const { word } = q;
  // A new question starts with an empty field and a closed hint.
  const [local, setLocal] = useState({ index: 0, text: "", hint: false });
  const { text: value, hint } = local.index === index ? local : { text: "", hint: false };
  const change = useCallback((update: (old: { text: string; hint: boolean }) => { text: string; hint: boolean }) =>
    setLocal(old => ({ index, ...update(old.index === index ? old : { text: "", hint: false }) })), [index]);
  const type = useCallback((key: string) => {
    if (state !== "ask") return;
    if (key === "ok") { if (value) answer(value); }
    else change(old => ({ ...old, text: key === "back" ? old.text.slice(0, -1) : old.text.length < 4 ? `${old.text}${key}` : old.text }));
  }, [state, value, answer, change]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || state === "wrong") return;
      if (q.kind === "choice") { const option = q.options[Number(event.key) - 1]; if (option !== undefined) answer(option); return; }
      if (/^[а-щьюяґєії]$/iu.test(event.key)) type(event.key.toLowerCase());
      else if (event.key === "Backspace") type("back");
      else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); type("ok"); }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [q, state, answer, type]);

  const long = q.options.some(option => option.length > 12);
  const shown = state === "right" ? word.full : `${word.before}${word.gap === null ? "" : "??"}${word.after}`;
  return (
    <main className="mx-auto max-w-4xl px-4 pt-5 pb-28 sm:px-6">
      <RoundHead total={total} done={done} again={q.again} onExit={onExit} />
      {state === "wrong" ? (
        <section className="mt-6 rounded-3xl border-2 border-sun bg-surface p-5 sm:p-7" aria-live="assertive">
          <p className="text-sm text-muted">Твоя відповідь: {given}. Правильно так:</p>
          <p className="mt-2 font-display text-3xl font-bold break-words"><WordView word={word} filled /></p>
          <p className="mt-4 text-lg"><b>{word.rule.title}. </b>{word.group.why}</p>
          {word.hint && <p className="mt-2 text-lg">Порівняй: <b>{word.hint}</b></p>}
          <button type="button" autoFocus onClick={next} className="mt-5 min-h-14 w-full rounded-2xl bg-primary px-6 text-base font-extrabold text-[#2b1408]">Зрозуміло, далі</button>
        </section>
      ) : (
        <div className="mt-6 grid items-center gap-6 min-[800px]:grid-cols-2">
          <section className="flex min-h-64 flex-col items-center justify-center rounded-3xl bg-[#1b1830] px-4 py-6 text-center text-white">
            <Vohnyk mood={state === "right" ? "joy" : "think"} className={`h-20 w-20 ${state === "right" ? "trainer-pop" : ""}`} />
            <p className="mt-2 text-base text-white/85">{word.ask}</p>
            <p className={`mt-3 max-w-full font-display font-bold break-words ${size(shown)}`} aria-live="polite"><WordView word={word} value={value} filled={state === "right"} /></p>
            <p className="mt-3 min-h-8 text-base font-bold text-[#ffc53d]" role="status">
              {state === "right" ? praise(index, quick, streak) : hint ? `💡 ${word.hint}` : q.again ? "Ще раз, тепер уже легше" : ""}
            </p>
            {word.hint && !hint && state === "ask" && <button type="button" onClick={() => change(old => ({ ...old, hint: true }))} className="min-h-12 rounded-2xl border border-white/40 px-4 text-sm font-bold">💡 Підказка</button>}
          </section>
          {q.kind === "choice" ? (
            <div className={`grid gap-3 ${long || q.options.length === 3 ? "" : "grid-cols-2"}`}>
              {q.options.map(option => (
                <button key={option} type="button" disabled={state !== "ask"} onClick={() => answer(option)}
                  className={`rounded-3xl border-2 px-3 py-3 font-extrabold transition-transform active:scale-95 ${option.length > 5 ? "min-h-20 text-xl" : "min-h-20 text-3xl"} ${state === "right" && option === word.answer ? "border-secondary bg-secondary/20" : "border-line bg-surface"}`}>
                  {state === "right" && option === word.answer ? "✓ " : ""}{option}
                </button>
              ))}
            </div>
          ) : (
            <div className="mx-auto grid w-full max-w-sm grid-cols-4 gap-2.5">
              {q.keys.map(key => <button key={key} type="button" onClick={() => type(key)} disabled={state !== "ask"} className={KEY}>{key}</button>)}
              <button type="button" onClick={() => type("back")} disabled={state !== "ask" || !value} aria-label="Стерти" className={KEY}>⌫</button>
              <button type="button" onClick={() => type("ok")} disabled={state !== "ask" || !value} className="col-span-full min-h-14 rounded-2xl bg-primary text-base font-extrabold text-[#2b1408] transition-transform active:scale-95 disabled:opacity-50">Готово</button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
