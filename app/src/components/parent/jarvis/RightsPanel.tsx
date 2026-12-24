"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { grantAction } from "@/app/actions/jarvis-handoff";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import type { DevOwner } from "@/lib/brainstorm";
import { GRANT_DAYS, GRANT_LABEL, GRANT_LIMITS, GRANT_MODES, MODE_LABEL, type Grant, type GrantChange, type GrantState, type GrantTerms } from "@/lib/grant";
import { OWNER_NAME } from "@/lib/handoff";

const secondary = "min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const OWNERS: DevOwner[] = ["claude", "codex"];

/** What JARVIS may do in this discussion without asking. */
export function RightsPanel({ sessionId, grant, state, timeZone }: { sessionId: string; grant?: Grant; state?: GrantState; timeZone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [terms, setTerms] = useState<GrantTerms>({ mode: grant?.mode ?? "report", owners: grant?.owners ?? OWNERS, days: GRANT_DAYS[1], max: grant?.max ?? GRANT_LIMITS[0] });
  const run = (change: GrantChange, done: string) => start(async () => {
    setMessage(null);
    const r = await grantAction(sessionId, grant?.at ?? null, change)
      .catch((): DecisionResult => ({ status: "error", message: "Зв’язок перервався. Онови сторінку й перевір, чи діє дозвіл." }));
    setMessage(r.status === "ok" ? { error: false, text: done } : { error: true, text: r.message });
    if (r.status === "ok" || r.stale) router.refresh();
  });

  const form = (
    <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); run({ kind: "grant", terms }, "Дозвіл діє в цих межах."); }}>
      <fieldset className="space-y-1">
        <legend className="text-[13px] font-bold">Як повідомляти</legend>
        {GRANT_MODES.map(mode => (
          <label key={mode} className="flex min-h-11 items-start gap-2 py-2 text-[14px]">
            <input type="radio" name="mode" className="mt-0.5 size-5 shrink-0" checked={terms.mode === mode} onChange={() => setTerms(t => ({ ...t, mode }))} />
            <span><b>{MODE_LABEL[mode]}.</b> {mode === "report" ? "Кожне прийняте завдання видно окремо на головній." : "На головній один рядок з підсумком за тиждень."}</span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="text-[13px] font-bold">Чиї результати</legend>
        <div className="flex flex-wrap gap-x-5">{OWNERS.map(o => (
          <label key={o} className="flex min-h-11 items-center gap-2 text-[14px]">
            <input type="checkbox" className="size-5 shrink-0" checked={terms.owners.includes(o)}
              onChange={event => setTerms(t => ({ ...t, owners: OWNERS.filter(x => (x === o ? event.target.checked : t.owners.includes(x))) }))} />{OWNER_NAME[o]}
          </label>))}</div>
      </fieldset>
      <div className="grid gap-3 min-[480px]:grid-cols-2">
        <label className="text-[13px] font-bold">Не більше завдань
          <select value={terms.max} onChange={event => setTerms(t => ({ ...t, max: Number(event.target.value) }))} className={`${parentInput} mt-1 w-full font-normal`}>
            {GRANT_LIMITS.map(n => <option key={n} value={n}>{n}</option>)}
          </select></label>
        <label className="text-[13px] font-bold">Строк
          <select value={terms.days} onChange={event => setTerms(t => ({ ...t, days: Number(event.target.value) }))} className={`${parentInput} mt-1 w-full font-normal`}>
            {GRANT_DAYS.map(n => <option key={n} value={n}>{n} днів</option>)}
          </select></label>
      </div>
      <button type="submit" disabled={pending || !terms.owners.length} className={parentButton}>Дозволити в цих межах</button>
    </form>
  );

  return (
    <Panel id="rights" title="Повноваження">
      <p className="font-bold">Приймати результати завдань без запиту: {grant && state ? GRANT_LABEL[state].toLowerCase() : "ні, Джарвіс щоразу питає"}</p>
      {grant && (
        <ul className="mt-2 space-y-1 text-[14px]">
          <li>Режим: {MODE_LABEL[grant.mode]}</li>
          <li>Виконавці: {grant.owners.map(o => OWNER_NAME[o]).join(", ")}</li>
          <li>Використано: {grant.used.length} з {grant.max}</li>
          <li>Діє до: {new Date(grant.until).toLocaleDateString("uk-UA", { timeZone, day: "numeric", month: "long", year: "numeric" })}</li>
        </ul>
      )}
      <p className="mt-2 text-[14px] text-p-muted">
        Лише для цього обговорення й коли зміни вже в основній версії коду, а Claude, ChatGPT і Gemini перевірили саме їх без важливих зауважень. Усе інше чекає на тебе.
        Публікації, злиття коду й витрати сюди не входять: дозвіл нічого з цього не запускає.
      </p>
      {grant && state && (
        <div className="mt-3 flex flex-wrap gap-2">
          {state === "paused" ? <button type="button" disabled={pending} className={secondary} onClick={() => run({ kind: "resume" }, "Паузу знято.")}>Зняти з паузи</button>
            : state === "active" && <button type="button" disabled={pending} className={secondary} onClick={() => run({ kind: "pause" }, "Призупинено. Результати знову чекають на тебе.")}>Призупинити</button>}
          <button type="button" disabled={pending} className={secondary} onClick={() => run({ kind: "revoke" }, "Дозвіл відкликано. Джарвіс знову питає.")}>Відкликати</button>
        </div>
      )}
      <details className="mt-2"><summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-bold">{grant ? "Змінити умови" : "Дозволити приймати без запиту"}</summary>{form}</details>
      <p role={message?.error ? "alert" : "status"} className={message ? `mt-2 font-bold ${message.error ? "text-p-danger" : ""}` : "sr-only"}>{message?.text ?? ""}</p>
    </Panel>
  );
}
