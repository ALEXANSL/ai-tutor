"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { askAllAction } from "@/app/actions/jarvis-handoff";
import { Panel } from "@/app/parent/ui";

/** Whether JARVIS goes on by itself in this discussion. */
export function AskSwitch({ sessionId, askAll }: { sessionId: string; askAll: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel id="rights" title="Самостійність Джарвіса">
      <p className="font-bold">{askAll ? "Питає тебе про кожен крок" : "Діє сам"}</p>
      <p className="mt-1 text-[14px] text-p-muted">
        {askAll ? "Плани, передача завдань і результати чекають на тебе."
          : "Питає лише про гроші, доступи, критичну етику й те, у чому ШІ не дійшли згоди. Результат приймає, коли зміни вже в основній версії й усі три ШІ їх схвалили."}
      </p>
      <button type="button" disabled={pending} className="mt-3 min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60" onClick={() => start(async () => {
        setError(null);
        const r = await askAllAction(sessionId, !askAll).catch((): DecisionResult => ({ status: "error", message: "Зв’язок перервався. Онови сторінку." }));
        if (r.status === "error") setError(r.message);
        router.refresh();
      })}>{askAll ? "Дозволити діяти самому" : "Питати мене про все"}</button>
      {error && <p role="alert" className="mt-2 font-bold text-p-danger">{error}</p>}
    </Panel>
  );
}
