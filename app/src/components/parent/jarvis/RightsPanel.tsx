"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { grantAction } from "@/app/actions/jarvis-handoff";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import type { DevOwner } from "@/lib/brainstorm";
import { GRANT_DAYS, GRANT_LABEL, GRANT_LIMITS, GRANT_MODES, MODE_LABEL, type Grant, type GrantChange, type GrantState, type GrantTerms } from "@/lib/grant";
import { OFFER_TERMS, type PastCase, type Trial } from "@/lib/grant-trial";
import { OWNER_NAME } from "@/lib/handoff";

const secondary = "min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const OWNERS: DevOwner[] = ["claude", "codex"];

const SHOWN = 3;

function Cases({ title, list }: { title: string; list: PastCase[] }) {
  if (!list.length) return null;
  return <>
    <p className="mt-2 font-bold">{title}</p>
    <ul className="list-disc space-y-1 pl-5">{list.slice(0, SHOWN).map(c => (
      <li key={`${c.roomId}-${c.task}-${c.at}`} className="wrap-anywhere">
        <Link className="font-bold text-p-primary" href={`/parent/brainstorm/${c.roomId}/memory#tasks`}>{c.task}. {c.title}</Link>{c.remark && <>: {c.remark}</>}
      </li>))}</ul>
    {list.length > SHOWN && <p className="text-p-muted">Показано {SHOWN} найновіші з {list.length}.</p>}
  </>;
}

function TrialResult({ trial: t, day }: { trial: Trial; day: (at: string) => string }) {
  return <div className="border-t border-p-line py-3 text-[14px] first:border-t-0">
    <p className="font-bold">{OWNER_NAME[t.owner]}, {t.from.slice(0, 10) === t.to.slice(0, 10) ? day(t.to) : `${day(t.from)} – ${day(t.to)}`}</p>
    <ul className="mt-1 space-y-1">
      <li>Перевірено робіт: {t.total}</li>
      <li>Повернуто на виправлення: {t.returned}, із них уже після приймання: {t.late}</li>
      <li>Без запиту прийнялося б щонайбільше: {t.silent}</li>
      <li>Помилок правила: {t.wrong.length}</li>
    </ul>
    <Cases title="Правило прийняло б, а ти повернув:" list={t.wrong} />
    <Cases title="Ти повернув, і правило теж спитало б тебе:" list={t.caught} />
    {!t.fit && <p className="mt-2 text-p-muted">{t.wrong.length ? "Правило помилилося б, тому Джарвіс цього не пропонує." : "Для пропозиції замало прикладів."}</p>}
  </div>;
}

/** What JARVIS may do in this discussion without asking. */
export function RightsPanel({ sessionId, grant, state, timeZone, offer, trials }: {
  sessionId: string; grant?: Grant; state?: GrantState; timeZone: string;
  /** Whose results JARVIS proposes to accept; empty when it proposes nothing. */
  offer: DevOwner[];
  /** The rule tried on past results; `null` when they could not be read. */
  trials: Trial[] | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [terms, setTerms] = useState<GrantTerms>({ mode: grant?.mode ?? "report", owners: offer.length ? offer : grant?.owners ?? OWNERS, days: GRANT_DAYS[1], max: grant?.max ?? GRANT_LIMITS[0] });
  const [editing, setEditing] = useState(false);
  const day = (at: string) => new Date(at).toLocaleDateString("uk-UA", { timeZone, day: "numeric", month: "long", year: "numeric" });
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
          <li>Діє до: {day(grant.until)}</li>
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
      {offer.length > 0 && (
        <section aria-label="Пропозиція Джарвіса" className="mt-3 rounded-xl border-2 border-p-primary p-4">
          <p className="font-bold">Джарвіс пропонує приймати без запиту результати {offer.map(o => OWNER_NAME[o]).join(" і ")}</p>
          <p className="mt-1 text-[14px]">
            На минулих роботах це правило не помилилося жодного разу. Межі: не більше {OFFER_TERMS.max} завдань, {OFFER_TERMS.days} днів, кожне прийняте завдання видно на головній.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={pending} className={parentButton} onClick={() => run({ kind: "grant", terms: { ...OFFER_TERMS, owners: offer } }, "Дозвіл діє в цих межах.")}>Дозволити в цих межах</button>
            <button type="button" disabled={pending} className={secondary} onClick={() => setEditing(true)}>Змінити умови</button>
            <button type="button" disabled={pending} className={secondary} onClick={() => run({ kind: "decline" }, "Залишено як є. Джарвіс і далі питає.")}>Залишити як є</button>
          </div>
        </section>
      )}
      {!trials ? <p role="alert" className="mt-3 text-[14px]">Не вдалося прочитати минулі роботи. Онови сторінку.</p> : trials.length > 0 && (
        <details className="mt-2" open={offer.length > 0}><summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-bold">Як це правило спрацювало б на минулих роботах</summary>
          {trials.map(t => <TrialResult key={t.owner} trial={t} day={day} />)}
          <p className="text-[14px] text-p-muted">
            Це лише підрахунок за журналом і збереженими оцінками трьох ШІ за останні 90 днів. Він нічого не приймає й не змінює прав. Чи були зміни тоді вже в основній версії коду, журнал не знає, тож запитів могло б лишитися більше.
          </p>
        </details>
      )}
      <details className="mt-2" open={editing} onToggle={event => setEditing(event.currentTarget.open)}><summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-bold">{grant ? "Змінити умови" : "Дозволити приймати без запиту"}</summary>{form}</details>
      <p role={message?.error ? "alert" : "status"} className={message ? `mt-2 font-bold ${message.error ? "text-p-danger" : ""}` : "sr-only"}>{message?.text ?? ""}</p>
    </Panel>
  );
}
