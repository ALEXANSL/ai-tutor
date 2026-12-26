"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QUICK_MS } from "@/lib/times-trainer";

const PRAISE = ["Так!", "Є!", "Точно!", "Правильно!"];
const NEXT_MS = 900;
export const praise = (index: number, quick: boolean, streak: number) => `${PRAISE[index % PRAISE.length]}${quick ? " ⚡ Швидко!" : ""}${streak >= 3 ? ` ✨ ${streak} поспіль` : ""}`;

/**
 * One round of a trainer: the queue, the first answer to each item and what is not reported yet.
 * No clock on the screen, nothing to lose: a missed item simply comes back a little later.
 * `keyOf`, `isRight` and `again` must keep their identity between renders.
 */
export function useRound<Q extends { again: boolean }, A, K extends string>({ questions, keyOf, isRight, again, onAnswers, onFinish, nextMs = NEXT_MS }: {
  questions: Q[];
  keyOf: (q: Q) => K;
  isRight: (q: Q, given: A) => boolean;
  again: (q: Q) => Q;
  /** Answers not reported yet; called at the end, on leaving and when the page is hidden. */
  onAnswers: (answers: { key: K; correct: boolean; ms: number }[], finished: boolean) => void;
  onFinish: (missed: Q[], right: number, total: number) => void;
  nextMs?: number;
}) {
  const [queue, setQueue] = useState(questions);
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<"ask" | "right" | "wrong">("ask");
  const [given, setGiven] = useState<A | null>(null);
  const [quick, setQuick] = useState(false);
  const [streak, setStreak] = useState(0);
  const [missed, setMissed] = useState<Q[]>([]);
  const started = useRef(0);
  const counted = useRef(new Set<K>());
  const unsent = useRef<{ key: K; correct: boolean; ms: number }[]>([]);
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
    setIndex(index + 1); setGiven(null); setState("ask");
  }, [index, queue.length, missed, total, onFinish, report]);

  useEffect(() => {
    if (state !== "right") return;
    const timer = setTimeout(next, nextMs);
    return () => clearTimeout(timer);
  }, [state, next, nextMs]);

  const answer = useCallback((value: A) => {
    if (state !== "ask") return;
    const correct = isRight(q, value), ms = Math.max(0, Math.round(performance.now() - started.current)), key = keyOf(q);
    if (!q.again && !counted.current.has(key)) {
      counted.current.add(key);
      unsent.current.push({ key, correct, ms: Math.min(ms, 3_600_000) });
    }
    setGiven(value); setQuick(correct && ms <= QUICK_MS); setStreak(correct ? streak + 1 : 0); setState(correct ? "right" : "wrong");
    if (!correct && !q.again) {
      if (!missed.some(item => keyOf(item) === key)) setMissed([...missed, q]);
      const at = Math.min(index + 3, queue.length);
      setQueue([...queue.slice(0, at), again(q), ...queue.slice(at)]);
    }
  }, [state, q, streak, missed, index, queue, isRight, keyOf, again]);

  return { q, index, state, given, quick, streak, total, done, answer, next };
}

export function RoundHead({ total, done, again, onExit }: { total: number; done: number; again: boolean; onExit: () => void }) {
  return (
    <div className="flex items-center gap-4">
      <button type="button" onClick={onExit} className="min-h-12 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">Завершити</button>
      <div className="flex flex-1 flex-wrap items-center justify-center gap-1 sm:gap-1.5 sm:pr-24" role="img" aria-label={`Зроблено ${done} з ${total}`}>
        {Array.from({ length: total }, (_, i) => <span key={i} className={`h-3 w-3 rounded-full sm:h-3.5 sm:w-3.5 ${i < done ? "bg-sun" : i === done && !again ? "bg-primary" : "bg-line"}`} />)}
      </div>
    </div>
  );
}
