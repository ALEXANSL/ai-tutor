"use client";
import Link from "next/link";
import { useState } from "react";
import { answerPlanAction } from "@/app/actions/brainstorm";
import { parentButton, parentInput } from "@/app/parent/ui";
import { MAX_DECISION_LENGTH, PLAN_ANSWER_LABEL, planAnswer, planQuestions, type BrainstormSession, type PlanAnswerStatus } from "@/lib/brainstorm";
import { DevPlanView, secondary } from "./RoomPlan";
import { CrossReview, TaskPackage } from "./RoomMaterials";
import { Rich } from "./RoomMessages";

/** The plan inside the conversation: what needs the parent is asked and answered right here. */
export function PlanBubble({ s, onSaved, onAnswered }: { s: BrainstormSession; onSaved: (s: BrainstormSession) => void; onAnswered: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [remark, setRemark] = useState("");
  const plan = s.devPlan!;
  const answer = planAnswer(s);
  const questions = answer ? [] : planQuestions(s);
  const send = async (status: PlanAnswerStatus) => {
    setBusy(true); setError(null);
    const r = await answerPlanAction(s.id, { plan: plan.createdAt, seen: answer?.status ?? "pending", status, ...(status === "returned" ? { remark } : {}) })
      .catch(() => ({ status: "error" as const, message: "Зв’язок перервався. Спробуй ще раз.", stale: false }));
    setBusy(false);
    if (r.status === "ok") { setChanging(false); setRemark(""); onAnswered(); return; }
    setError(r.message);
    if (r.stale) onAnswered();
  };
  const settled = answer?.status === "approved";
  return (
    <div className="space-y-3">
      <p className="font-bold"><Rich text={plan.goal} /></p>
      <p className="text-[14px] text-p-muted">Завдань: {plan.tasks.length}. {answer?.by === "jarvis" ? "Питань до тебе немає, тож Джарвіс почав сам." : answer ? `Твоя відповідь: ${PLAN_ANSWER_LABEL[answer.status].toLocaleLowerCase("uk")}.` : ""}</p>
      {answer?.remark && <p className="text-[14px] whitespace-pre-wrap wrap-anywhere">Твоє зауваження: {answer.remark}</p>}
      {!answer && <div className="rounded-xl bg-p-warn/15 px-3 py-2.5 text-[14px]">
        <b>{questions.length ? "Потрібна твоя відповідь" : "Погодити план?"}</b>
        {questions.length > 0 && <ul className="mt-1 list-disc space-y-1 pl-5">{questions.map((q, i) => <li key={i}><Rich text={q} /></li>)}</ul>}
      </div>}
      {!settled && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={parentButton} onClick={() => void send("approved")}>Погодити</button>
        <button type="button" disabled={busy} aria-expanded={changing} className={secondary} onClick={() => setChanging(c => !c)}>Змінити…</button>
        {answer?.status !== "deferred" && <button type="button" disabled={busy} className={secondary} onClick={() => void send("deferred")}>Відкласти</button>}
      </div>}
      {changing && !settled && <form className="space-y-2" onSubmit={event => { event.preventDefault(); void send("returned"); }}>
        <textarea aria-label="Що змінити в плані" placeholder="Що змінити в плані?" required rows={3} maxLength={MAX_DECISION_LENGTH} value={remark} onChange={event => setRemark(event.target.value)} className={`${parentInput} py-2.5`} />
        <button type="submit" disabled={busy || !remark.trim()} className={secondary}>Повернути із зауваженням</button>
      </form>}
      {error && <p role="alert" className="text-[14px] font-bold text-p-danger">{error}</p>}
      {settled && !s.private && <Link href={`/parent/brainstorm/${s.id}/memory#tasks`} className="inline-flex min-h-11 items-center font-bold text-p-primary">Як ідуть завдання →</Link>}
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold text-p-primary">Завдання й перевірки</summary>
        <DevPlanView s={s} />
        <TaskPackage s={s} onSaved={onSaved} />
        <CrossReview s={s} onSaved={onSaved} />
      </details>
    </div>
  );
}
