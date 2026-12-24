"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { answerPlanAction, correctDecisionAction, forgetAction, recordDecisionAction, withdrawDecisionAction, type DecisionResult } from "@/app/actions/brainstorm";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import { MAX_DECISION_LENGTH, type PlanAnswerStatus } from "@/lib/brainstorm";
import { EvidencePanel, type Evidence, type EvidenceView } from "./EvidencePanel";

const secondary = "min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";

const key = (record: Evidence) => `${record.itemId}#${record.revision}`;

/** The memory of a case plus the parent's own decisions and answers. Recording one starts no work and costs nothing. */
export function CaseMemory({ sessionId, view, timeZone }: { sessionId: string; view: EvidenceView; timeZone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string; about?: string } | null>(null);
  // Kept per plan version, so a lost answer never loses the text.
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  // Kept per revision: after a change on another device the box shows the new wording.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [forgetting, setForgetting] = useState<string | null>(null);
  // One id per decision until it is saved: repeating after a lost answer does not record it twice.
  const requestId = useRef<string | null>(null);
  const writable = view.kind === "ready" && view.memory.status === "ready";

  const run = (action: () => Promise<DecisionResult>, done: string, after?: () => void, about?: string) => start(async () => {
    setMessage(null);
    const result = await action().catch((): DecisionResult => ({ status: "error", message: "Зв’язок перервався. Спробуй ще раз." }));
    setMessage(result.status === "ok" ? { error: false, text: done } : { error: true, text: result.message, about });
    if (result.status === "ok") { after?.(); router.refresh(); }
    else if (result.stale) router.refresh();
  });

  const planActions = (record: Evidence, close: () => void) => {
    const seen = record.approval ?? "pending";
    const remark = remarks[record.itemId] ?? "";
    const answer = (status: PlanAnswerStatus, done: string) => run(() => answerPlanAction(record.roomId, {
      plan: new Date(Number(record.fragmentId.slice("plan-".length))).toISOString(), seen, status, ...(status === "returned" ? { remark } : {}),
    }), done, close, record.itemId);
    return (
      <div className="mt-4 space-y-3 border-t border-p-line pt-4">
        {message?.error && message.about === record.itemId && <p role="alert" className="font-bold text-p-danger">{message.text}</p>}
        <div className="flex flex-wrap gap-2">
          {seen !== "approved" && <button type="button" disabled={pending} className={parentButton} onClick={() => answer("approved", "План погоджено.")}>Погодити</button>}
          {seen !== "deferred" && <button type="button" disabled={pending} className={secondary} onClick={() => answer("deferred", "План відкладено.")}>Відкласти</button>}
        </div>
        <form className="space-y-2" onSubmit={event => { event.preventDefault(); answer("returned", "План повернуто із зауваженням."); }}>
          <textarea aria-label="Зауваження до плану" placeholder="Що змінити в плані?" required maxLength={MAX_DECISION_LENGTH} rows={3} value={remark}
            onChange={event => setRemarks(all => ({ ...all, [record.itemId]: event.target.value }))} className={`${parentInput} w-full py-2.5`} />
          <button type="submit" disabled={pending || !remark.trim()} className={secondary}>Повернути із зауваженням</button>
        </form>
        <p className="text-[13px] text-p-muted">Погоджений план іде в роботу. Сама відповідь нічого не коштує. Зауваження врахують, коли ти сам натиснеш «Скласти план заново» в обговоренні.</p>
      </div>
    );
  };

  const actions = (record: Evidence, close: () => void) => {
    if (record.kind === "approval") return /^plan-\d+$/.test(record.fragmentId) ? planActions(record, close) : null;
    const own = record.kind === "decision" && record.author === "owner";
    const advice = record.kind === "proposal" && record.author === "agent" && record.roomId === sessionId;
    // The parent's own question is the discussion itself, not something remembered from it.
    if (!own && record.author !== "agent") return null;
    const decisionId = record.itemId.slice(`${record.roomId}-decision-`.length);
    const wording = edits[key(record)] ?? record.text;
    return (
      <div className="mt-4 space-y-3 border-t border-p-line pt-4">
        {message?.error && message.about === record.itemId && <p role="alert" className="font-bold text-p-danger">{message.text}</p>}
        {advice && <>
          <button type="button" disabled={pending} className={parentButton}
            onClick={() => { close(); run(() => recordDecisionAction(sessionId, { id: crypto.randomUUID(), text: record.text, from: record.itemId }), "Пораду записано як твоє рішення."); }}>Прийняти як моє рішення</button>
          <p className="text-[13px] text-p-muted">Це лише запис. Жодна робота чи оплата не почнеться.</p>
        </>}
        {own && <>
          <form className="space-y-2" onSubmit={event => {
            event.preventDefault();
            run(() => correctDecisionAction(record.roomId, { id: decisionId, text: wording, seen: record.revision }), "Рішення виправлено.", close, record.itemId);
          }}>
            <textarea aria-label="Нове формулювання рішення" required minLength={3} maxLength={MAX_DECISION_LENGTH} rows={3} value={wording}
              onChange={event => setEdits(all => ({ ...all, [key(record)]: event.target.value }))} className={`${parentInput} w-full py-2.5`} />
            <button type="submit" disabled={pending || wording.trim().length < 3 || wording.trim() === record.text} className={parentButton}>Зберегти виправлення</button>
          </form>
          <button type="button" disabled={pending} className={secondary}
            onClick={() => { close(); run(() => withdrawDecisionAction(record.roomId, decisionId), "Рішення скасовано."); }}>Скасувати рішення</button>
          <p className="text-[13px] text-p-muted">Скасоване рішення зникне зі списку й пошуку, але лишиться в історії.</p>
        </>}
        {forgetting === record.itemId ? (
          <div role="group" aria-label="Забути запис" className="space-y-3 rounded-xl border border-p-line p-4">
            <p className="text-[15px]">
              {own ? "Рішення буде стерто разом з усіма попередніми формулюваннями. Повернути його не можна. " : "Запис зникне з пам’яті й пошуку та не повернеться з новим підсумком. "}
              Самі репліки обговорення залишаться, і в ньому ШІ їх бачитимуть. Щоб прибрати й їх, видали обговорення.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} className={secondary}
                onClick={() => run(() => forgetAction(record.roomId, own ? { decision: decisionId } : { text: record.text }), "Запис забуто.", () => { setForgetting(null); close(); }, record.itemId)}>Так, забути</button>
              <button type="button" disabled={pending} className={secondary} onClick={() => setForgetting(null)}>Ні</button>
            </div>
          </div>
        ) : <button type="button" disabled={pending} className={secondary} onClick={() => setForgetting(record.itemId)}>Забути</button>}
      </div>
    );
  };

  return (
    <>
      {writable && (
        <Panel title="Записати рішення">
          <form className="flex flex-col gap-2 min-[820px]:flex-row min-[820px]:items-start" onSubmit={event => {
            event.preventDefault();
            requestId.current ??= crypto.randomUUID();
            const decision = { id: requestId.current, text };
            run(() => recordDecisionAction(sessionId, decision), "Рішення записано.", () => { requestId.current = null; setText(""); });
          }}>
            <textarea aria-label="Твоє рішення" placeholder="Що вирішено?" required minLength={3} maxLength={MAX_DECISION_LENGTH} rows={2} value={text}
              onChange={event => { setText(event.target.value); requestId.current = null; }} className={`${parentInput} flex-1 py-2.5`} />
            <button type="submit" disabled={pending || text.trim().length < 3} className={parentButton}>{pending ? "Записую…" : "Записати"}</button>
          </form>
          <p className="mt-2 text-[13px] text-p-muted">Наступні раунди цього обговорення і його продовжень спиратимуться на твої рішення. Сам запис нічого не запускає.</p>
        </Panel>
      )}
      <p role={message?.error ? "alert" : "status"} className={message ? `mb-4 font-bold ${message.error ? "text-p-danger" : ""}` : "sr-only"}>{message?.text}</p>
      <EvidencePanel view={view} timeZone={timeZone} actions={actions} />
    </>
  );
}
