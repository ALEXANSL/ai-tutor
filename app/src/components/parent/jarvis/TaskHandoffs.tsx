"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DecisionResult } from "@/app/actions/brainstorm";
import { checkResultsAction, handoffAction } from "@/app/actions/jarvis-handoff";
import { startPlanTaskAction } from "@/app/actions/jarvis-dev";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import { MAX_DECISION_LENGTH } from "@/lib/brainstorm";
import { MAX_LESSON_LENGTH } from "@/lib/lesson";
import { HANDOFF_LABEL, OWNER_NAME, type Handoff, type Handoffs } from "@/lib/handoff";

const secondary = "min-h-11 rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const PR_URL = "https://github.com/ALEXANSL/ai-tutor/pull/";

/** Who has which task of the plan. `null` when the log could not be read. */
export function TaskHandoffs({ sessionId, approved, view, timeZone, started = {}, canStart = false }: {
  /** Claude Code can be started from here, and what it has already got (by task and version). */
  started?: Record<string, { text: string; url?: string; again: boolean; unsure: boolean }>; canStart?: boolean; sessionId: string; approved: boolean; view: Handoffs | null; timeZone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error: boolean; text: string; about?: string } | null>(null);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [lessons, setLessons] = useState<Record<string, boolean>>({});
  const [stopped, setStopped] = useState<Record<string, boolean>>({});

  const key = (h: Handoff) => `${h.plan}#${h.task}#${h.version}`;
  const lost: DecisionResult = { status: "error", message: "Зв’язок перервався. Онови сторінку й перевір стан." };
  const step = (h: Handoff, answer: Parameters<typeof handoffAction>[2], done: string) => start(async () => {
    setMessage(null);
    const r = await handoffAction(sessionId, { plan: h.plan, task: h.task, version: h.version }, answer).catch(() => lost);
    const about = `${h.plan}#${h.task}`;
    setMessage(r.status === "ok" ? { error: false, text: done, about } : { error: true, text: r.message, about });
    if (r.status === "ok" || r.stale) router.refresh();
  });
  const copy = (h: Handoff) => navigator.clipboard.writeText(h.pack!).then(
    () => setMessage({ error: false, text: `Скопійовано. Встав у ${OWNER_NAME[h.owner]}.`, about: `${h.plan}#${h.task}` }),
    () => setMessage({ error: true, text: "Не вдалося скопіювати. Виділи текст завдання вручну.", about: `${h.plan}#${h.task}` }),
  );

  if (!view) return <Panel id="tasks" title="Передача завдань"><p role="alert">Не вдалося прочитати журнал завдань. Онови сторінку, перш ніж щось передавати.</p></Panel>;
  if (!view.earlier.length && !approved && view.current.every(h => h.phase === "none")) return null;

  const row = (h: Handoff, old = false) => {
    const out = h.phase === "delivered" || h.phase === "working" || h.phase === "review";
    const ready = !old && approved;
    return (
      <li key={key(h)} className="space-y-3 border-t border-p-line py-4 first:border-t-0 first:pt-0">
        <div>
          <p className="font-bold wrap-anywhere">{h.task}. {h.title}</p>
          <p className="text-[14px] text-p-muted">
            {OWNER_NAME[h.owner]} · {h.byRule ? "Джарвіс прийняв сам: зміни в основній версії, три ШІ схвалили" : HANDOFF_LABEL[h.phase]}
            {h.at && ` · ${new Date(h.at).toLocaleString("uk-UA", { timeZone, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}`}
          </p>
          {h.pr && <a href={`${PR_URL}${h.pr}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-bold text-p-primary">Переглянути результат на GitHub (PR {h.pr})</a>}
          {h.remark && <p className="text-[14px] wrap-anywhere">Твоє зауваження: {h.remark}</p>}
        </div>
        {out && !ready && <p role="alert" className="font-bold text-p-danger">Дозволу на це завдання вже немає. Зупини {OWNER_NAME[h.owner]} і відклич завдання.</p>}
        {ready && (h.phase === "none" || h.phase === "assigned") && (h.blocked
          ? <p className="text-[14px] text-p-muted">{h.blocked}</p>
          : <button type="button" disabled={pending} className={parentButton} onClick={() => step(h, { kind: "handOver" }, "Завдання готове. Тепер скопіюй його виконавцю.")}>Передати завдання</button>)}
        {h.pack && canStart && (dev => <div className="space-y-2">
          {dev && <p className="text-[14px]">{dev.text}{dev.url && <> · <a href={dev.url} target="_blank" rel="noreferrer" className="font-bold text-p-primary">Відкрити роботу ↗</a></>}</p>}
          {dev?.unsure ? <Link href="/parent/jarvis/dev" className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">Перевірити й запустити ще раз →</Link>
            : (!dev || dev.again) && <button type="button" disabled={pending} className={parentButton} onClick={() => start(async () => {
              setMessage(null);
              const r = await startPlanTaskAction(sessionId, { plan: h.plan, task: h.task, version: h.version }).catch(() => ({ status: "error" as const, message: "Зв’язок перервався. Онови сторінку й перевір стан." }));
              setMessage({ error: r.status === "error", text: r.status === "error" ? r.message : "Передано в Claude Code.", about: `${h.plan}#${h.task}` });
              router.refresh();
            })}>Запустити в Claude Code</button>}
        </div>)(started[`${h.task}#${h.version}`])}
        {h.pack && <>
          <button type="button" className={canStart ? secondary : parentButton} onClick={() => void copy(h)}>Скопіювати для {OWNER_NAME[h.owner]}</button>
          <details><summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-bold">Текст завдання</summary>
            <pre className="max-h-96 overflow-auto rounded-xl bg-p-bg p-3 text-[13px] whitespace-pre-wrap wrap-anywhere">{h.pack}</pre></details>
        </>}
        {ready && (h.phase === "review" || h.byRule) && <>
          {h.phase === "review" && <button type="button" disabled={pending} className={parentButton} onClick={() => step(h, { kind: "accept" }, "Роботу прийнято.")}>Прийняти роботу</button>}
          <form className="space-y-2" onSubmit={event => { event.preventDefault(); step(h, { kind: h.byRule ? "undo" : "return", remark: remarks[key(h)] ?? "", lesson: lessons[key(h)] ?? false }, `Роботу повернуто із зауваженням.${h.byRule ? " Тепер у цьому обговоренні Джарвіс питає тебе про все." : ""}`); }}>
            <textarea aria-label={`Зауваження до ${h.task}`} placeholder="Що виправити?" required minLength={3} maxLength={MAX_DECISION_LENGTH} rows={2} value={remarks[key(h)] ?? ""}
              onChange={event => setRemarks(all => ({ ...all, [key(h)]: event.target.value }))} className={`${parentInput} w-full py-2.5`} />
            <label className="flex min-h-11 items-start gap-2 py-2 text-[14px]">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={lessons[key(h)] ?? false} onChange={event => setLessons(all => ({ ...all, [key(h)]: event.target.checked }))} />
              <span>Це правило й на майбутнє: додавати до нових завдань для {OWNER_NAME[h.owner]} (до {MAX_LESSON_LENGTH} символів).</span>
            </label>
            <button type="submit" disabled={pending || (remarks[key(h)] ?? "").trim().length < 3} className={secondary}>Повернути із зауваженням</button>
          </form>
        </>}
        {out && <details open={!ready}><summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-bold">Відкликати завдання</summary>
          <label className="flex min-h-11 items-start gap-2 text-[14px]">
            <input type="checkbox" className="mt-1 size-5 shrink-0" checked={stopped[key(h)] ?? false} onChange={event => setStopped(all => ({ ...all, [key(h)]: event.target.checked }))} />
            <span>Підтверджую: {OWNER_NAME[h.owner]} над цим не працює. Застосунок сам його не зупиняє.</span>
          </label>
          <button type="button" disabled={pending || !stopped[key(h)]} className={`${secondary} mt-2`} onClick={() => step(h, { kind: "withdraw", stopped: true }, "Завдання відкликано.")}>Відкликати</button>
        </details>}
        {message?.about === `${h.plan}#${h.task}` && <p role={message.error ? "alert" : "status"} className={`font-bold ${message.error ? "text-p-danger" : ""}`}>{message.text}</p>}
      </li>
    );
  };

  return (
    <Panel id="tasks" title="Передача завдань">
      <p className="mb-4 text-[14px] text-p-muted">
        Кожне завдання має одного виконавця. {canStart ? "Передане завдання можна запустити в Claude Code кнопкою або скопіювати виконавцю." : "Передане завдання чекає, доки ти напишеш Claude чи Codex взяти його або вставиш їм текст завдання."}
        Якщо для плану ввімкнено автоматичну перевірку PR, вона, як і раніше, витрачає бюджет ШІ.
      </p>
      {view.earlier.length > 0 && <>
        <h3 className="mb-2 font-bold">За попередньою версією плану</h3>
        <ul className="mb-4">{view.earlier.map(h => row(h, true))}</ul>
      </>}
      <ul>{view.current.map(h => row(h))}</ul>
      {approved && view.current.some(h => h.phase === "delivered" || h.phase === "working") && (
        <button type="button" disabled={pending} className={secondary} onClick={() => start(async () => {
          setMessage(null);
          const r = await checkResultsAction(sessionId).catch(() => ({ status: "error" as const, message: "Не вдалося перевірити GitHub. Спробуй пізніше." }));
          setMessage(r.status === "ok" ? { error: false, text: r.found ? `Нових результатів: ${r.found}.` : "Нових результатів поки немає." } : { error: true, text: r.message });
          if (r.status === "ok" && r.found) router.refresh();
        })}>{pending ? "Перевіряю…" : "Перевірити результати на GitHub"}</button>
      )}
      <Link href="/parent/jarvis/lessons" className="flex min-h-11 items-center text-[14px] font-bold text-p-primary">Уроки агентів →</Link>
      <p role={message?.error ? "alert" : "status"} className={message && !message.about ? `mt-2 font-bold ${message.error ? "text-p-danger" : ""}` : "sr-only"}>{message && !message.about ? message.text : ""}</p>
    </Panel>
  );
}
