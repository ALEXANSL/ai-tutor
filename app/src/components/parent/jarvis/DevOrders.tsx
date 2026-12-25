"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { autoDevAction, devStepAction, refreshDevAction, type DevResult } from "@/app/actions/jarvis-dev";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import { DEV_AGENT_NAME, MAX_REMARK, ROUTINE_PROMPT, devStatus, orderText, type DevAgent, type DevOrder, type DevState } from "@/lib/jarvis-dev";

const secondary = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const lost: DevResult = { status: "error", message: "Зв’язок перервався. Онови сторінку й перевір стан." };
export type ShownOrder = DevOrder & { now: DevState };

export function DevOrders({ orders, coders, auto, timeZone }: { orders: ShownOrder[] | null; coders: Record<DevAgent, boolean>; auto: boolean | null; timeZone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ about: string; error: boolean; text: string } | null>(null);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [sure, setSure] = useState<Record<string, boolean>>({});
  const run = (about: string, what: () => Promise<DevResult>, done: string) => start(async () => {
    setMessage(null);
    const r = await what().catch(() => lost);
    setMessage(r.status === "ok" ? { about, error: false, text: done } : { about, error: true, text: r.message });
    router.refresh();
  });
  const copy = (about: string, text: string, done: string) => navigator.clipboard.writeText(text).then(
    () => setMessage({ about, error: false, text: done }), () => setMessage({ about, error: true, text: "Не вдалося скопіювати. Виділи текст вручну." }));
  const note = (about: string) => message?.about === about && <p role={message.error ? "alert" : "status"} className={`text-[14px] font-bold ${message.error ? "text-p-danger" : "text-p-success"}`}>{message.text}</p>;

  const card = (o: ShownOrder) => {
    const { text, turn } = devStatus(o, o.now), last = o.runs.at(-1);
    const again = o.now === "failed" || o.now === "unsure" || (o.now === "new" && coders[o.agent]);
    const order = o.plan ? o.text : orderText(o, last?.remark, o.pr?.number);
    return <li key={o.id} id={`order-${o.id}`} className="scroll-mt-20 space-y-3 border-t border-p-line py-4 first:border-t-0 first:pt-0">
      <div>
        <p className="font-bold wrap-anywhere">{o.title}</p>
        <p className={`text-[14px] ${turn === "you" ? "font-bold" : "text-p-muted"}`}>{text}</p>
        <p className="text-[13px] text-p-muted">{DEV_AGENT_NAME[o.agent]} · {new Date(o.updatedAt).toLocaleString("uk-UA", { timeZone, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}{last?.by === "jarvis" ? " · запустив Джарвіс" : ""}</p>
        {last?.remark && <p className="mt-1 text-[14px] wrap-anywhere">Твоє зауваження: {last.remark}</p>}
        <div className="flex flex-wrap gap-x-4">
          {last?.url && <a href={last.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">Відкрити роботу ↗</a>}
          {o.pr && <a href={o.pr.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">Зміни на GitHub (PR {o.pr.number}) ↗</a>}
          {o.plan && <Link href={`/parent/brainstorm/${o.plan.room}/memory#tasks`} className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">План →</Link>}
        </div>
      </div>
      {o.now === "pr" && o.pr?.checks === "pass" && <button type="button" disabled={pending} className={parentButton} onClick={() => run(o.id, () => devStepAction(o.id, { kind: "release" }), "Випущено. Сайт оновиться за кілька хвилин.")}>Випустити на сайт</button>}
      {again && coders[o.agent] && <div className="space-y-2">
        {o.now === "unsure" && <label className="flex min-h-11 items-start gap-2 text-[14px]"><input type="checkbox" className="mt-0.5 size-5 flex-none" checked={sure[o.id] ?? false} onChange={e => setSure(all => ({ ...all, [o.id]: e.target.checked }))} />Я перевірив: {DEV_AGENT_NAME[o.agent]} цього завдання не має.</label>}
        <button type="button" disabled={pending || (o.now === "unsure" && !sure[o.id])} className={parentButton} onClick={() => run(o.id, () => devStepAction(o.id, { kind: "start", ...(o.now === "unsure" ? { sure: true } : {}) }), "Передано.")}>{o.now === "new" ? "Передати в роботу" : "Запустити ще раз"}</button>
      </div>}
      {!o.plan && o.now === "pr" && coders[o.agent] && <form className="space-y-2" onSubmit={e => { e.preventDefault(); const said = (remarks[o.id] ?? "").trim(); run(o.id, () => devStepAction(o.id, { kind: "remark", text: said }), "Повернуто із зауваженням."); setRemarks(all => ({ ...all, [o.id]: "" })); }}>
        <textarea aria-label={`Зауваження: ${o.title}`} placeholder="Що виправити?" rows={2} maxLength={MAX_REMARK} value={remarks[o.id] ?? ""} onChange={e => setRemarks(all => ({ ...all, [o.id]: e.target.value }))} className={`${parentInput} py-2.5`} />
        <button type="submit" disabled={pending || (remarks[o.id] ?? "").trim().length < 3} className={secondary}>Повернути із зауваженням</button>
      </form>}
      {turn !== "done" && <div className="flex flex-wrap items-center gap-2">
        {!last?.url && <button type="button" className={o.now === "new" && !coders[o.agent] ? parentButton : secondary} onClick={() => void copy(o.id, order, `Скопійовано. Встав у ${DEV_AGENT_NAME[o.agent]}.`)}>Скопіювати текст</button>}
        <details className="w-full"><summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold">Прибрати завдання</summary>
          <p className="mb-2 text-[14px] text-p-muted">Прибирається лише запис. Якщо виконавець уже працює, зупини його у вікні «Відкрити роботу».</p>
          <button type="button" disabled={pending} className={secondary} onClick={() => run(o.id, () => devStepAction(o.id, { kind: "close" }), "Прибрано.")}>Прибрати</button>
        </details>
      </div>}
      {note(o.id)}
    </li>;
  };
  const open = orders?.filter(o => devStatus(o, o.now).turn !== "done") ?? [], past = orders?.filter(o => devStatus(o, o.now).turn === "done") ?? [];
  return <>
    <Panel title="Завдання">
      {!orders ? <p role="alert">Не вдалося прочитати завдання. Онови сторінку.</p> : open.length ? <ul>{open.map(card)}</ul>
        : <p>Нічого не в роботі. Опиши потрібну зміну на <Link href="/parent" className="font-bold text-p-primary">головній</Link> і вибери «Розробка».</p>}
      {open.length > 0 && <button type="button" disabled={pending} className={`${secondary} mt-3`} onClick={() => run("all", refreshDevAction, "Оновлено.")}>{pending ? "Перевіряю…" : "Перевірити зараз"}</button>}
      {note("all")}
      {past.length > 0 && <details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center font-bold">Завершені: {past.length}</summary><ul>{past.map(card)}</ul></details>}
    </Panel>
    <Panel title="Автоматичний режим">
      {auto === null ? <p role="alert">Не вдалося прочитати налаштування.</p> : <>
        <p className="mb-3 text-[14px]">{auto ? "Увімкнено." : "Вимкнено: усе запускаєш і випускаєш ти."} В автоматичному режимі Джарвіс сам віддає Claude Code завдання погоджених планів, не більше трьох на добу, і сам випускає зміни, які пройшли перевірки. Для завдань плану потрібне ще й схвалення трьох ШІ, воно платне: ≈ $0,25–0,40 за перевірку.</p>
        <button type="button" disabled={pending || (!auto && !coders.claude)} className={auto ? secondary : parentButton} onClick={() => run("auto", () => autoDevAction(!auto), auto ? "Вимкнено." : "Увімкнено.")}>{auto ? "Вимкнути" : "Увімкнути"}</button>
        {!auto && !coders.claude && <p className="mt-2 text-[14px] text-p-muted">Спершу підключи Claude Code.</p>}
      </>}
      {note("auto")}
    </Panel>
    <Panel id="connect" title="Підключення">
      <ul className="space-y-4 text-[15px]">
        <li><b>Claude Code: {coders.claude ? "підключено ✓" : "не підключено"}</b>
          <details open={!coders.claude}><summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold text-p-primary">Як підключити (5 хвилин)</summary>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Скопіюй інструкцію для виконавця: <button type="button" className={`${secondary} mt-1`} onClick={() => void copy("connect", ROUTINE_PROMPT, "Інструкцію скопійовано.")}>Скопіювати інструкцію</button></li>
              <li>Відкрий <a href="https://claude.ai/code/routines" target="_blank" rel="noreferrer" className="font-bold text-p-primary">claude.ai/code/routines ↗</a> і створи нове завдання. Назва: «Джарвіс». Встав інструкцію.</li>
              <li>Тригер: <b>API</b>. Репозиторій: <b>ai-tutor</b>. У Connectors прибери все зайве: Gmail, Drive та інше виконавцю не потрібні.</li>
              <li>Натисни Create. З’явиться токен, його показують один раз: скопіюй його та адресу (URL).</li>
              <li>У <a href="https://vercel.com/dashboard" target="_blank" rel="noreferrer" className="font-bold text-p-primary">Vercel ↗</a> відкрий проєкт <b>ai-tutor-8zmb</b>, Settings, Environment Variables. Додай <code>CLAUDE_ROUTINE_URL</code> (адреса) і <code>CLAUDE_ROUTINE_TOKEN</code> (токен), лише для Production.</li>
              <li>Напиши Claude в чаті «додав», щоб він перезібрав застосунок. Сам токен у чат не надсилай.</li>
            </ol></details></li>
        <li><b>Gemini через Google Jules: {coders.gemini ? "підключено ✓" : "не підключено"}</b>
          <details><summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold text-p-primary">Як підключити (необов’язково)</summary>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Увійди на <a href="https://jules.google.com" target="_blank" rel="noreferrer" className="font-bold text-p-primary">jules.google.com ↗</a> і дай доступ до репозиторію ai-tutor.</li>
              <li>У налаштуваннях Jules створи API-ключ.</li>
              <li>Додай його у Vercel як <code>JULES_API_KEY</code>, лише для Production, і напиши Claude «додав».</li>
            </ol></details></li>
        <li><b>Codex: лише через копіювання</b><p className="text-[14px] text-p-muted">Запускати його із застосунку поки не можна. Результат Джарвіс знайде на GitHub сам.</p></li>
      </ul>
      {note("connect")}
    </Panel>
  </>;
}
