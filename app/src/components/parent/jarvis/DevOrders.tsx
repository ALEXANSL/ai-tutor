"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { autoDevAction, devStepAction, refreshDevAction, type DevResult } from "@/app/actions/jarvis-dev";
import { Panel, parentButton, parentInput } from "@/app/parent/ui";
import { DEV_AGENT_NAME, MAX_REMARK, devStatus, orderText, type DevAgent, type DevOrder, type DevState } from "@/lib/jarvis-dev";

const secondary = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";
const lost: DevResult = { status: "error", message: "Зв’язок перервався. Онови сторінку й перевір стан." };
/** `quiet`: handed over a while ago and nobody has begun. */
export type ShownOrder = DevOrder & { now: DevState; quiet: boolean; /** Released in the last days: still news. */ fresh?: boolean };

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
        <p className={`text-[14px] ${turn === "you" || o.quiet ? "font-bold" : "text-p-muted"}`}>{o.quiet ? "Claude ще не почав: нагадай йому" : text}</p>
        <p className="text-[13px] text-p-muted">{DEV_AGENT_NAME[o.agent]} · {new Date(o.updatedAt).toLocaleString("uk-UA", { timeZone, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}{last?.by === "jarvis" ? " · запустив Джарвіс" : ""}</p>
        {last?.remark && <p className="mt-1 text-[14px] wrap-anywhere">Твоє зауваження: {last.remark}</p>}
        <div className="flex flex-wrap gap-x-4">
          {last?.url && <a href={last.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">{o.agent === "claude" ? "Запис у черзі ↗" : "Відкрити роботу ↗"}</a>}
          {o.pr && <a href={o.pr.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">Зміни на GitHub (PR {o.pr.number}) ↗</a>}
          {o.plan && <Link href={`/parent/brainstorm/${o.plan.room}/memory#tasks`} className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">План →</Link>}
        </div>
      </div>
      {o.now === "pr" && o.pr?.checks === "pass" && <button type="button" disabled={pending} className={parentButton} onClick={() => run(o.id, () => devStepAction(o.id, { kind: "release" }), "Випущено. Сайт оновиться за кілька хвилин.")}>Випустити на сайт</button>}
      {again && coders[o.agent] && <div className="space-y-2">
        {o.now === "unsure" && <label className="flex min-h-11 items-start gap-2 text-[14px]"><input type="checkbox" className="mt-0.5 size-5 flex-none" checked={sure[o.id] ?? false} onChange={e => setSure(all => ({ ...all, [o.id]: e.target.checked }))} />Я перевірив: {DEV_AGENT_NAME[o.agent]} цього завдання не має.</label>}
        <button type="button" disabled={pending || (o.now === "unsure" && !sure[o.id])} className={parentButton} onClick={() => run(o.id, () => devStepAction(o.id, { kind: "start", ...(o.now === "unsure" ? { sure: true } : {}) }), "Передано.")}>{o.now === "new" ? "Передати в роботу" : "Запустити ще раз"}</button>
      </div>}
      {o.quiet && coders.claude && <button type="button" disabled={pending} className={parentButton} onClick={() => run(o.id, () => devStepAction(o.id, { kind: "start" }), "Нагадано.")}>Нагадати Claude</button>}
      {!o.plan && o.now === "pr" && coders[o.agent] && <form className="space-y-2" onSubmit={e => { e.preventDefault(); const said = (remarks[o.id] ?? "").trim(); run(o.id, () => devStepAction(o.id, { kind: "remark", text: said }), "Повернуто із зауваженням."); setRemarks(all => ({ ...all, [o.id]: "" })); }}>
        <textarea aria-label={`Зауваження: ${o.title}`} placeholder="Що виправити?" rows={2} maxLength={MAX_REMARK} value={remarks[o.id] ?? ""} onChange={e => setRemarks(all => ({ ...all, [o.id]: e.target.value }))} className={`${parentInput} py-2.5`} />
        <button type="submit" disabled={pending || (remarks[o.id] ?? "").trim().length < 3} className={secondary}>Повернути із зауваженням</button>
      </form>}
      {turn !== "done" && <div className="flex flex-wrap items-center gap-2">
        {!last?.url && <button type="button" className={o.now === "new" && !coders[o.agent] ? parentButton : secondary} onClick={() => void copy(o.id, order, `Скопійовано. Встав у ${DEV_AGENT_NAME[o.agent]}.`)}>Скопіювати текст</button>}
        <details className="w-full"><summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold">Прибрати завдання</summary>
          <p className="mb-2 text-[14px] text-p-muted">Прибирається лише запис. {o.agent === "claude" ? "Якщо Claude уже працює, напиши йому в чаті проєкту, щоб зупинився." : "Якщо виконавець уже працює, зупини його у вікні «Відкрити роботу»."}</p>
          <button type="button" disabled={pending} className={secondary} onClick={() => run(o.id, () => devStepAction(o.id, { kind: "close" }), "Прибрано.")}>Прибрати</button>
        </details>
      </div>}
      {note(o.id)}
    </li>;
  };
  const open = orders?.filter(o => devStatus(o, o.now).turn !== "done") ?? [], fresh = orders?.filter(o => o.fresh) ?? [], past = orders?.filter(o => devStatus(o, o.now).turn === "done" && !o.fresh) ?? [];
  return <>
    <Panel title="Завдання">
      {!orders ? <p role="alert">Не вдалося прочитати завдання. Онови сторінку.</p> : open.length ? <ul>{open.map(card)}</ul>
        : <p>Нічого не в роботі. Опиши потрібну зміну на <Link href="/parent" className="font-bold text-p-primary">головній</Link> і вибери «Розробка».</p>}
      {open.length > 0 && <button type="button" disabled={pending} className={`${secondary} mt-3`} onClick={() => run("all", refreshDevAction, "Оновлено.")}>{pending ? "Перевіряю…" : "Перевірити зараз"}</button>}
      {note("all")}
      {fresh.length > 0 && <section aria-labelledby="dev-fresh" className="mt-5"><h3 id="dev-fresh" className="mb-3 font-bold text-p-success">Уже на сайті</h3><ul>{fresh.map(card)}</ul></section>}
      {past.length > 0 && <details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center font-bold">Завершені: {past.length}</summary><ul>{past.map(card)}</ul></details>}
    </Panel>
    <Panel title="Автоматичний режим">
      {auto === null ? <p role="alert">Не вдалося прочитати налаштування.</p> : <>
        <p className="mb-3 text-[14px]">{auto ? "Увімкнено." : "Вимкнено."} Завдання, які ти сам передаєш Claude, він виконує й випускає завжди, цей режим для них не потрібен. Режим стосується погоджених планів: Джарвіс сам віддає Claude їхні завдання, не більше трьох на добу, і випускає зміни, які пройшли перевірки. Для завдань плану потрібне ще й схвалення трьох ШІ, воно платне: ≈ $0,25–0,40 за перевірку.</p>
        <button type="button" disabled={pending || (!auto && !coders.claude)} className={auto ? secondary : parentButton} onClick={() => run("auto", () => autoDevAction(!auto), auto ? "Вимкнено." : "Увімкнено.")}>{auto ? "Вимкнути" : "Увімкнути"}</button>
        {!auto && !coders.claude && <p className="mt-2 text-[14px] text-p-muted">Потрібен доступ до GitHub.</p>}
      </>}
      {note("auto")}
    </Panel>
    <Panel id="connect" title="Підключення">
      <ul className="space-y-4 text-[15px]">
        <li><b>Claude: {coders.claude ? "працює через GitHub ✓" : "немає доступу до GitHub"}</b>
          <p className="text-[14px] text-p-muted">{coders.claude ? "Нічого встановлювати чи вводити не треба. Джарвіс пише номер завдання в чергу на GitHub, Claude бере його й відкриває PR. Текст завдання на GitHub не потрапляє. Якщо ліміт підписки вичерпано, завдання зачекає." : "Поки що скопіюй текст завдання й надішли його Claude в чаті проєкту."}</p></li>
        <li><b>Gemini через Google Jules: {coders.gemini ? "підключено ✓" : "не підключено"}</b>
          <details><summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-bold text-p-primary">Як підключити (необов’язково)</summary>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Увійди на <a href="https://jules.google.com" target="_blank" rel="noreferrer" className="font-bold text-p-primary">jules.google.com ↗</a> і дай доступ до репозиторію ai-tutor.</li>
              <li>У налаштуваннях Jules створи API-ключ.</li>
              <li>Додай його у Vercel як <code>JULES_API_KEY</code>, лише для Production, і напиши Claude «додав».</li>
            </ol></details></li>
        <li><b>Codex: лише через копіювання</b><p className="text-[14px] text-p-muted">Запускати його із застосунку поки не можна. Результат Джарвіс знайде на GitHub сам.</p></li>
      </ul>
    </Panel>
  </>;
}
