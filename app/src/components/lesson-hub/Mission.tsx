"use client";
import { useEffect, useRef, useState } from "react";
import { missionQuestionAction, missionStepAction } from "@/app/actions/lesson-hub";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { MathText } from "@/components/shared/MathText";
import type { MissionQuestion, MissionSlot, MissionStepReply } from "@/lib/lesson-hub/contracts";

type Card = MissionQuestion & { wrong: string[]; correct?: boolean; offerReview?: boolean };
type Step = { action: "answer"; optionId: string } | { action: "skip" | "reveal" };
export const isClosed = (slot: MissionSlot) => slot.status === "mastered" || slot.status === "review";
const main = "min-h-12 rounded-full bg-primary px-6 font-bold text-white disabled:opacity-60", quiet = "min-h-12 rounded-full border-2 border-line px-5 font-bold disabled:opacity-60";

/** One question at a time, from the server, which also grades and remembers. A wrong answer gives a hint
 * and another try; after two she can ask for the solution; any question can be skipped and found again. */
export function Mission({ deckId, quizRevision, onSlots, onHomework }: { deckId: string; quizRevision: string; onSlots: (slots: MissionSlot[]) => void; onHomework?: () => void }) {
  const [slots, setSlots] = useState<MissionSlot[] | null>(null);
  /** The questions still to come in this pass. */
  const [ahead, setAhead] = useState<string[]>([]);
  const [card, setCard] = useState<Card | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState(false);
  // The same press sent again after a lost reply keeps its id, so it counts once.
  const sent = useRef<{ what: string; requestId: string } | null>(null);
  const alive = useRef(true), report = useRef(onSlots);
  useEffect(() => { report.current = onSlots; });

  function keep(next: MissionSlot[]) { setSlots(next); report.current(next); }
  /** Without `slotId`: continue where she stopped. */
  async function show(slotId?: string, later?: string[]) {
    const reply = await missionQuestionAction({ deckId, quizRevision, ...(slotId ? { slotId } : {}) }).catch(() => null);
    if (!alive.current) return;
    setBusy(false);
    if (reply?.status === "changed") return setChanged(true);
    if (reply?.status !== "ok") return setError(reply?.message ?? "Не вдалося відкрити питання. Спробуй ще раз.");
    const shown = reply.question?.slotId;
    keep(reply.slots);
    setCard(reply.question && { ...reply.question, wrong: [] });
    setAhead(later ?? reply.slots.filter(slot => !isClosed(slot) && slot.slotId !== shown).map(slot => slot.slotId));
  }
  const first = useRef(show);
  useEffect(() => { alive.current = true; void first.current(); return () => { alive.current = false; }; }, []);
  function go(list: string[]) { setBusy(true); setError(""); void show(list[0], list.slice(1)); }

  async function step(what: Step): Promise<Extract<MissionStepReply, { status: "ok" }> | null> {
    if (!card || busy) return null;
    setBusy(true); setError("");
    const same = JSON.stringify([card.slotId, what]);
    if (sent.current?.what !== same) sent.current = { what: same, requestId: crypto.randomUUID() };
    const reply = await missionStepAction({ deckId, quizRevision, requestId: sent.current.requestId, slotId: card.slotId, questionId: card.question.id, ...what }).catch(() => null);
    if (!alive.current) return null;
    setBusy(false);
    if (reply?.status === "changed") { setChanged(true); return null; }
    if (reply?.status !== "ok") { setError(reply?.message ?? "Не вдалося перевірити відповідь. Спробуй ще раз."); return null; }
    sent.current = null;
    keep((slots ?? []).map(slot => slot.slotId === reply.slot.slotId ? reply.slot : slot));
    return reply;
  }
  async function choose(optionId: string) {
    const reply = await step({ action: "answer", optionId });
    if (reply) setCard(now => now && { ...now, correct: reply.correct ?? undefined, hint: reply.hint, solution: reply.solution, offerReview: reply.offerReview, wrong: reply.correct ? now.wrong : [...now.wrong, optionId] });
  }
  async function reveal() {
    const reply = await step({ action: "reveal" });
    if (reply) setCard(now => now && { ...now, correct: false, hint: undefined, solution: reply.solution });
  }
  function next() { if (ahead.length) go(ahead); else { setError(""); setCard(null); } }
  async function skip() { if (slots?.some(slot => slot.slotId === card?.slotId && slot.status === "mastered") || await step({ action: "skip" })) next(); }

  const box = "space-y-5 rounded-3xl bg-surface p-4 sm:p-6";
  if (changed) return <div role="status" className={box}><p className="font-bold">Питання цього уроку щойно оновили. Відкрий місію ще раз.</p><button type="button" onClick={() => window.location.reload()} className={main}>Оновити</button></div>;
  if (!slots) return <div role="status" className={box}>{error ? <><p className="font-bold">{error}</p><button type="button" disabled={busy} onClick={() => { setBusy(true); setError(""); void show(); }} className={main}>Спробувати ще раз</button></> : <p className="font-bold">Вогник готує питання…</p>}</div>;

  if (!card) {
    const right = slots.filter(slot => slot.status === "mastered").length, open = slots.filter(slot => !isClosed(slot)).map(slot => slot.slotId);
    return <div className="flex flex-col items-center gap-4 rounded-3xl bg-surface p-6 text-center">
      <Vohnyk mood={right * 2 >= slots.length ? "joy" : "wink"} className="h-28 w-28" />
      <h2 className="font-display text-2xl font-bold">Правильно {right} з {slots.length}</h2>
      <p>{right === slots.length ? "Місію виконано!" : open.length ? `Ще чекають питання: ${open.length}. До них можна повернутися будь-коли.` : "Решту питань розібрано з поясненням."}</p>
      {error && <p role="alert" className="font-bold text-danger">{error}</p>}
      <div className="flex flex-wrap justify-center gap-3">
        {open.length > 0 ? <button type="button" disabled={busy} onClick={() => go(open)} className={onHomework ? quiet : main}>Повернутися до них</button>
          : <button type="button" disabled={busy} onClick={() => go(slots.map(slot => slot.slotId))} className={quiet}>Пройти ще раз</button>}
        {onHomework && <button type="button" onClick={onHomework} className={main}>До домашньої роботи →</button>}
      </div>
    </div>;
  }

  const { question, solution } = card, index = slots.findIndex(slot => slot.slotId === card.slotId);
  return <div className={box}>
    <div className="flex items-center gap-3">
      <span className="text-sm font-bold text-muted">Питання {index + 1} з {slots.length}</span>
      <span className="flex flex-1 gap-1.5" aria-hidden="true">{slots.map((slot, i) => <span key={slot.slotId} className={"h-2 flex-1 rounded-full " + (i === index ? "bg-primary" : slot.status === "mastered" ? "bg-secondary" : slot.status === "review" ? "bg-sun" : "bg-line")} />)}</span>
    </div>
    <h2 className="text-xl font-extrabold sm:text-2xl"><MathText text={question.displayMd} /></h2>
    <ul className="grid gap-3 sm:grid-cols-2">
      {question.options.map(option => {
        const good = solution?.optionId === option.id, bad = card.wrong.includes(option.id);
        return <li key={option.id}><button type="button" disabled={busy || !!solution || bad} onClick={() => void choose(option.id)}
          className={"flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-bold transition active:scale-[0.98] " + (good ? "border-secondary bg-secondary/20" : bad ? "border-line bg-surface-alt opacity-60" : "border-line bg-surface-alt hover:border-primary")}>
          <span className="min-w-0 flex-1"><MathText text={option.displayMd} /></span>
          {good && <span aria-label="Правильна відповідь">✓</span>}{bad && <span aria-label="Неправильно">✕</span>}
        </button></li>;
      })}
    </ul>
    <div role="status" className="empty:hidden">
      {solution ? <div className="flex items-start gap-3 rounded-2xl bg-surface-alt p-4"><Vohnyk mood={card.correct ? "joy" : "think"} sparks={false} className="h-12 w-12 flex-none" /><div className="min-w-0"><p className="font-extrabold">{card.correct ? "Правильно!" : "Розберімо разом"}</p><p className="whitespace-pre-line"><MathText text={solution.explanation} /></p></div></div>
        : card.hint ? <div className="flex items-start gap-3 rounded-2xl bg-sun/25 p-4"><Vohnyk mood="wink" sparks={false} className="h-12 w-12 flex-none" /><div className="min-w-0"><p className="font-extrabold">{card.wrong.length ? "Ще не так. Спробуй ще." : "Підказка"}</p><p><MathText text={card.hint} /></p></div></div> : null}
    </div>
    {error && <p role="alert" className="font-bold text-danger">{error}</p>}
    <div className="flex flex-wrap justify-end gap-3">
      {solution ? <button type="button" disabled={busy} onClick={next} className={main}>{ahead.length ? "Далі →" : "Завершити"}</button> : <>
        {card.offerReview && <button type="button" disabled={busy} onClick={() => void reveal()} className={quiet}>Показати розв&apos;язання</button>}
        <button type="button" disabled={busy} onClick={() => void skip()} className={quiet}>Пропустити</button></>}
    </div>
  </div>;
}
