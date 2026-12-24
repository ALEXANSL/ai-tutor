import Link from "next/link";
import type { BudgetSnapshot } from "@/server/ai/store";
import { allowance, type priorities } from "@/lib/jarvis";
import { RoomFocus } from "../RoomFocus";
import { displayTitle, type BrainstormState } from "@/lib/brainstorm";
import { dayLabel, type WaitingItem } from "@/lib/deferred-ideas";
import { GRANT_LABEL, type GrantState } from "@/lib/grant";
import { STATE_LABEL } from "@/components/parent/brainstorm/labels";
import { Panel, parentButton, parentInput } from "../ui";


const link = "inline-flex min-h-12 items-center font-bold text-p-primary";
const dollars = (n: number) => new Intl.NumberFormat("uk-UA", { style: "currency", currency: "USD" }).format(n);

const SHOWN = 5;

export function JarvisOverview({ rooms, budget, waiting: items, rights = [] }: {
  waiting: WaitingItem[] | null;
  /** What JARVIS may do without asking; `null` when it could not be read. */
  rights?: { roomId: string; room: string; state: GrantState; used: number; max: number }[] | null;
  rooms: ReturnType<typeof priorities> | null;
  budget: Pick<BudgetSnapshot, "spentUsd" | "limitUsd" | "month"> | null;
}) {
  const meter = budget && allowance(budget.spentUsd, budget.limitUsd);
  const waiting = items && items.filter(w => w.kind !== "done");
  const done = (items ?? []).filter(w => w.kind === "done");
  return <>
    <RoomFocus />
    {/* Quiet when nothing waits; a failed read is never shown as "nothing waits". */}
    {!waiting && <Panel title="Чекає на тебе"><p role="alert">Не вдалося прочитати, що чекає на твою відповідь. Онови сторінку.</p></Panel>}
    {waiting && waiting.length > 0 && <Panel title={`Чекає на тебе: ${waiting.length}`}>
      {waiting.slice(0, SHOWN).map(w => <Link key={w.key} href={`/parent/brainstorm/${w.roomId}/memory${w.kind === "idea" ? "#later" : w.kind === "plan" ? "" : "#tasks"}`}
        className="block border-t border-p-line py-3 first-of-type:border-t-0 hover:text-p-primary">
        <strong className="line-clamp-2 wrap-anywhere">{w.text || "План розробки"}</strong>
        {w.reason && <span className="line-clamp-2 text-sm wrap-anywhere">Чому відкладено: {w.reason}</span>}
        <span className="block text-sm text-p-muted wrap-anywhere">{w.kind === "plan" ? "План на погодження" : w.kind === "result" ? "Перевір результат завдання" : w.kind === "recall" ? "План змінився або не погоджений: зупини виконавця й відклич завдання" : w.planApproved ? "План погоджено, час повернутися до ідеї" : "Час повернутися до ідеї"} · {dayLabel(w.since)} · {w.room}</span>
      </Link>)}
      {waiting.length > SHOWN && <p className="border-t border-p-line pt-3 text-sm text-p-muted">Показано {SHOWN} найновіших. Решта з’явиться, коли відповіси на ці.</p>}
    </Panel>}
    {(done.length > 0 || !rights || rights.length > 0) && <Panel title="Виконано самостійно">
      {done.slice(0, SHOWN).map(w => <Link key={w.key} href={`/parent/brainstorm/${w.roomId}/memory#tasks`} className="block border-t border-p-line py-3 first-of-type:border-t-0 hover:text-p-primary">
        <strong className="line-clamp-2 wrap-anywhere">{w.text}</strong>
        <span className="block text-sm text-p-muted wrap-anywhere">Прийнято за твоїм дозволом · {dayLabel(w.since)} · {w.room}</span>
      </Link>)}
      {done.length > SHOWN && <p className="border-t border-p-line pt-3 text-sm text-p-muted">Показано {SHOWN} найновіших за тиждень із {done.length}.</p>}
      {items && !done.length && <p className="text-sm text-p-muted">За останній тиждень нічого.</p>}
      {!rights ? <p role="alert" className="mt-2">Не вдалося прочитати твої дозволи. Онови сторінку.</p> : rights.length > 0 && <>
        <h3 className="mt-3 font-bold">Повноваження</h3>
        {rights.map(r => <Link key={r.roomId} href={`/parent/brainstorm/${r.roomId}/memory#rights`} className="block border-t border-p-line py-3 first-of-type:border-t-0 hover:text-p-primary">
          <span className="line-clamp-2 wrap-anywhere">Приймати результати: {r.room}</span>
          <span className="block text-sm text-p-muted">{GRANT_LABEL[r.state]} · використано {r.used} з {r.max}</span>
        </Link>)}
      </>}
    </Panel>}
    <div id="jarvis" className="grid gap-x-5 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Panel title="Продовжити обговорення">
          <form action="/parent/brainstorm" method="get" role="search" className="mb-3 flex flex-wrap gap-2">
            <input type="hidden" name="view" value="all" />
            <input name="q" type="search" required maxLength={200} aria-label="Знайти в пам’яті" placeholder="Знайти в пам’яті" className={`${parentInput} min-w-0 flex-1`} />
            <button type="submit" className={parentButton}>Знайти</button>
          </form>
          {!rooms ? <p role="status">Не вдалося прочитати обговорення. Онови сторінку.</p> : <>
            <p className="mb-2 text-sm text-p-muted">Серед останніх тем ({rooms.sampled}) поточних — {rooms.active}, із них на паузі — {rooms.waiting}.</p>
            {!rooms.recent.length && <p>Серед останніх тем немає поточних обговорень.</p>}
            {rooms.recent.map(s => <Link key={s.id} id={"room-" + s.id} href={"/parent/brainstorm/" + s.id + "?origin=jarvis"}
              className="block scroll-mt-20 border-t border-p-line py-4 hover:text-p-primary">
              <strong className="block wrap-anywhere">{displayTitle(s) || "Без назви"}</strong>
              <span className="text-sm text-p-muted">{STATE_LABEL[s.state as BrainstormState] ?? "Стан невідомий"} · Раундів — {s.round}</span>
            </Link>)}
          </>}
          <div className="flex flex-wrap justify-between gap-2">
            <Link href="/parent/brainstorm?new=1#new" className={link}>＋ Нова тема</Link>
            <Link href="/parent/brainstorm?view=all" className={link}>Усі обговорення →</Link>
            <Link href="/parent/brainstorm?view=archive" className={link}>Архів рішень →</Link>
            <Link href="/parent/jarvis/lessons" className={link}>Уроки агентів →</Link>
          </div>
        </Panel>
      </div>
      <div>
        <Panel title="Бюджет AI-Tutor">
          {meter && budget ? <>
            <p role="status" className={meter.percent >= 90 ? "font-bold text-p-danger" : "font-bold"}>{meter.status}</p>
            <p className="my-2 text-2xl font-bold">{dollars(meter.remaining)} залишилось</p>
            <progress className="w-full" aria-label="Використано місячного бюджету" value={meter.percent} max={100} />
            <p className="text-sm">{budget.month} · {dollars(budget.spentUsd)} з {dollars(budget.limitUsd)}</p>
          </> : <p role="status">Дані бюджету недоступні. Перевір підключення й онови сторінку.</p>}
          <p className="mt-2 text-sm text-p-muted">На час відкриття сторінки. Ліміти підписок Codex і Claude та баланс API тут не враховано.</p>
          <Link href="/parent/budget" className={link}>Витрати за функціями →</Link>
        </Panel>
      </div>
    </div>
  </>;
}
