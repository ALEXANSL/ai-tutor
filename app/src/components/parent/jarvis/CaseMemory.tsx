"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { recordDecisionAction, withdrawDecisionAction, type DecisionResult } from "@/app/actions/brainstorm";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import { MAX_DECISION_LENGTH } from "@/lib/brainstorm";
import { EvidencePanel, type Evidence, type EvidenceView } from "./EvidencePanel";

/** The memory of a case plus the parent's own decisions. Recording one starts no work and costs nothing. */
export function CaseMemory({ sessionId, view, timeZone }: { sessionId: string; view: EvidenceView; timeZone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  // One id per decision until it is saved: repeating after a lost answer does not record it twice.
  const requestId = useRef<string | null>(null);
  const writable = view.kind === "ready" && view.memory.status === "ready";

  const run = (action: () => Promise<DecisionResult>, done: string, after?: () => void) => start(async () => {
    setMessage(null);
    const result = await action().catch((): DecisionResult => ({ status: "error", message: "Зв’язок перервався. Спробуй ще раз." }));
    setMessage(result.status === "ok" ? { error: false, text: done } : { error: true, text: result.message });
    if (result.status === "ok") { after?.(); router.refresh(); }
  });

  const actions = (record: Evidence, close: () => void) => {
    const own = record.kind === "decision" && record.author === "owner";
    const advice = record.kind === "proposal" && record.author === "agent" && record.roomId === sessionId;
    if (!own && !advice) return null;
    return (
      <div className="mt-4 border-t border-p-line pt-4">
        {advice && <button type="button" disabled={pending} className={parentButton}
          onClick={() => { close(); run(() => recordDecisionAction(sessionId, { id: crypto.randomUUID(), text: record.text, from: record.itemId }), "Пораду записано як твоє рішення."); }}>Прийняти як моє рішення</button>}
        {own && <button type="button" disabled={pending} className="min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60"
          onClick={() => { close(); run(() => withdrawDecisionAction(record.roomId, record.itemId.slice(`${record.roomId}-decision-`.length)), "Рішення скасовано."); }}>Скасувати рішення</button>}
        <p className="mt-2 text-[13px] text-p-muted">{own ? "Рішення зникне зі списку й пошуку." : "Це лише запис. Жодна робота чи оплата не почнеться."}</p>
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
          <p className="mt-2 text-[13px] text-p-muted">Наступні раунди цього обговорення спиратимуться на твої рішення. Сам запис нічого не запускає.</p>
        </Panel>
      )}
      <p role={message?.error ? "alert" : "status"} className={message ? `mb-4 font-bold ${message.error ? "text-p-danger" : ""}` : "sr-only"}>{message?.text}</p>
      <EvidencePanel view={view} timeZone={timeZone} actions={actions} />
    </>
  );
}
