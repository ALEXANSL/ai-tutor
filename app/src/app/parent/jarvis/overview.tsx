import Link from "next/link";
import type { BudgetSnapshot } from "@/server/ai/store";
import { allowance, type priorities } from "@/lib/jarvis";
import { AskJarvis } from "@/components/parent/jarvis/AskJarvis";
import { RoomFocus } from "../RoomFocus";
import { displayTitle, type BrainstormState } from "@/lib/brainstorm";
import { dayLabel, type WaitingItem } from "@/lib/deferred-ideas";
import { STATE_LABEL } from "@/components/parent/brainstorm/labels";
import { SectionIcon } from "@/components/parent/SectionIcon";
import type { DevAgent } from "@/lib/jarvis-dev";
import type { Subject } from "@/lib/jarvis-task";
import type { WorkItem } from "@/server/jarvis/work";
import { Panel, parentButton, parentInput } from "../ui";

const link = "inline-flex min-h-12 items-center font-bold text-p-primary";
const dollars = (n: number) => new Intl.NumberFormat("uk-UA", { style: "currency", currency: "USD" }).format(n);

const SHOWN = 5;
const COLOR: Record<WorkItem["section"], string> = { studio: "#FF7A50", "course-studio": "#7C6CF0", "scenario-studio": "#C0662E", dev: "#2F6FED" };

function Work({ items }: { items: WorkItem[] }) {
  return <>{items.slice(0, SHOWN).map(w => <Link key={w.key} href={w.href} prefetch={false} className="flex min-h-14 items-center gap-3 border-t border-p-line py-2.5 first-of-type:border-t-0 hover:text-p-primary">
    <SectionIcon section={w.section} color={COLOR[w.section]} className="size-9" />
    <span className="min-w-0"><strong className="line-clamp-2 wrap-anywhere">{w.title}</strong><span className="block text-sm text-p-muted">{w.status}</span></span>
  </Link>)}
  {items.length > SHOWN && <p className="border-t border-p-line pt-3 text-sm text-p-muted">Показано {SHOWN} із {items.length}. Решта у своїх розділах.</p>}</>;
}

export function JarvisOverview({ rooms, budget, waiting: items, work = [], subjects, coders }: {
  /** What the studios are doing; null when it could not be read. */
  work?: WorkItem[] | null;
  subjects?: readonly Subject[];
  /** Which coding AIs can be started from here. */
  coders?: Record<DevAgent, boolean>;
  waiting: WaitingItem[] | null;
  rooms: ReturnType<typeof priorities> | null;
  budget: Pick<BudgetSnapshot, "spentUsd" | "limitUsd" | "month"> | null;
}) {
  const meter = budget && allowance(budget.spentUsd, budget.limitUsd);
  const waiting = items && items.filter(w => w.kind !== "done");
  const done = (items ?? []).filter(w => w.kind === "done");
  const mine = (work ?? []).filter(w => w.turn === "you"), going = (work ?? []).filter(w => w.turn === "agents"), drafts = (work ?? []).filter(w => w.turn === "draft");
  const asks = (waiting?.length ?? 0) + mine.length;
  // Never "nothing waits" when something could not be read.
  const status = !waiting || !work ? undefined : [asks ? `Чекає на тебе: ${asks}` : "Нічого не чекає на тебе", going.length ? `у роботі: ${going.length}` : ""].filter(Boolean).join(" · ");
  return <>
    <RoomFocus />
    <AskJarvis subjects={subjects} coders={coders} status={status} />
    <div id="jarvis" className="grid items-start gap-3 lg:grid-cols-3">
      <details name="jarvis-management" open={!waiting || !work} className="rounded-3xl border-b-4 border-[var(--primary)] bg-p-surface open:col-span-full">
        <summary className="cursor-pointer rounded-3xl bg-[color-mix(in_srgb,var(--primary)_13%,transparent)] p-5 font-bold">
          Управління · Потрібна твоя увага ({waiting && work ? asks : "?"})
          <span className="mt-1 block text-sm font-normal">У роботі · {going.length} · Чернетки · {drafts.length} · Виконано · {done.length}</span>
        </summary>
    {/* Quiet when nothing waits; a failed read is never shown as "nothing waits". */}
    {!waiting && <Panel title="Чекає на тебе"><p role="alert">Не вдалося прочитати, що чекає на твою відповідь. Онови сторінку.</p></Panel>}
    {waiting && waiting.length > 0 && <Panel title={`Чекає на тебе: ${waiting.length}`}>
      {waiting.slice(0, SHOWN).map(w => <Link key={w.key} href={w.kind === "plan" || w.kind === "talk" ? `/parent/brainstorm/${w.roomId}?origin=jarvis` : `/parent/brainstorm/${w.roomId}/memory${w.kind === "idea" ? "#later" : "#tasks"}`}
        className="block border-t border-p-line py-3 first-of-type:border-t-0 hover:text-p-primary">
        <strong className="line-clamp-2 wrap-anywhere">{w.text || "План розробки"}</strong>
        {w.reason && <span className="line-clamp-2 text-sm wrap-anywhere">{w.kind === "talk" ? "" : w.kind === "plan" ? "Чому питаю: " : "Чому відкладено: "}{w.reason}</span>}
        <span className="block text-sm text-p-muted wrap-anywhere">{w.kind === "talk" ? "Поки тебе не було, обговорення зупинилось" : w.kind === "plan" ? "План на погодження" : w.kind === "result" ? "Агенти самі не завершили: глянь на результат" : w.kind === "recall" ? "План змінився або не погоджений: зупини виконавця й відклич завдання" : w.planApproved ? "План погоджено, час повернутися до ідеї" : "Час повернутися до ідеї"} · {dayLabel(w.since)}{w.kind === "talk" ? "" : ` · ${w.room}`}</span>
      </Link>)}
      {waiting.length > SHOWN && <p className="border-t border-p-line pt-3 text-sm text-p-muted">Показано {SHOWN} найновіших. Решта з’явиться, коли відповіси на ці.</p>}
    </Panel>}
    {!work && <Panel title="Майстерні"><p role="alert">Не вдалося прочитати, що готують майстерні. Онови сторінку.</p></Panel>}
    {mine.length > 0 && <Panel title={`Потрібна твоя дія: ${mine.length}`}><Work items={mine} /></Panel>}
    {going.length > 0 && <Panel title="У роботі"><Work items={going} /></Panel>}
    {drafts.length > 0 && <Panel title="Створено, ще не запущено"><Work items={drafts} /></Panel>}
    {done.length > 0 && <Panel title="Виконано самостійно">
      {done.slice(0, SHOWN).map(w => <Link key={w.key} href={`/parent/brainstorm/${w.roomId}/memory#tasks`} className="block border-t border-p-line py-3 first-of-type:border-t-0 hover:text-p-primary">
        <strong className="line-clamp-2 wrap-anywhere">{w.text}</strong>
        <span className="block text-sm text-p-muted wrap-anywhere">Зміни в основній версії, три ШІ схвалили · {dayLabel(w.since)} · {w.room}</span>
      </Link>)}
      {done.length > SHOWN && <p className="border-t border-p-line pt-3 text-sm text-p-muted">Показано {SHOWN} найновіших за тиждень із {done.length}.</p>}
    </Panel>}
      </details>
      <details name="jarvis-management" className="rounded-3xl border-b-4 border-[var(--accent-voice)] bg-p-surface open:col-span-full">
        <summary className="cursor-pointer rounded-3xl bg-[color-mix(in_srgb,var(--accent-voice)_13%,transparent)] p-5 font-bold">
          Мозковий штурм · Джарвіс
          <span className="mt-1 block text-sm font-normal">Продовжити обговорення, знайти рішення або почати нове</span>
        </summary>
        <Panel title="Продовжити обговорення">
          <Link className={link} href="/parent/brainstorm?new=1#new">Почати обговорення →</Link>
          <form action="/parent/brainstorm" method="get" role="search" className="mb-3 flex flex-wrap gap-2">
            <input type="hidden" name="view" value="all" />
            <input name="q" type="search" required maxLength={200} aria-label="Знайти в пам’яті" placeholder="Знайти в пам’яті" className={`${parentInput} min-w-0 flex-1`} />
            <button type="submit" className={parentButton}>Знайти</button>
          </form>
          {!rooms ? <p role="status">Не вдалося прочитати обговорення. Онови сторінку.</p> : <>
            {!rooms.recent.length && <p>Поточних обговорень немає.</p>}
            {rooms.recent.map(s => <Link key={s.id} id={"room-" + s.id} href={"/parent/brainstorm/" + s.id + "?origin=jarvis"}
              className="block scroll-mt-20 border-t border-p-line py-4 hover:text-p-primary">
              <strong className="block wrap-anywhere">{displayTitle(s) || "Без назви"}</strong>
              <span className="text-sm text-p-muted">{STATE_LABEL[s.state as BrainstormState] ?? "Стан невідомий"} · раундів: {s.round}</span>
            </Link>)}
          </>}
          <div className="flex flex-wrap justify-between gap-2">
            <Link href="/parent/brainstorm?view=all" className={link}>Усі обговорення →</Link>
            <Link href="/parent/brainstorm?view=archive" className={link}>Архів рішень →</Link>
            <Link href="/parent/jarvis/dev" className={link}>Розробка →</Link>
            <Link href="/parent/jarvis/lessons" className={link}>Уроки агентів →</Link>
          </div>
        </Panel>
      </details>
      <div>
        <Panel title="Бюджет AI-Tutor">
          {meter && budget ? <>
            <p role="status" className={meter.percent >= 90 ? "font-bold text-p-danger" : "font-bold"}>{meter.status}</p>
            <p className="my-2 text-2xl font-bold">{dollars(meter.remaining)} залишилось</p>
            <progress className="h-2 w-full appearance-none overflow-hidden rounded-full bg-p-line [&::-moz-progress-bar]:bg-p-primary [&::-webkit-progress-bar]:bg-p-line [&::-webkit-progress-value]:bg-p-primary" aria-label="Використано місячного бюджету" value={meter.percent} max={100} />
            <p className="text-sm">{budget.month} · {dollars(budget.spentUsd)} з {dollars(budget.limitUsd)}</p>
          </> : <p role="status">Дані бюджету недоступні. Перевір підключення й онови сторінку.</p>}
          <p className="mt-2 text-sm text-p-muted">Підписки Claude й Codex і баланс API тут не враховано.</p>
          <Link href="/parent/budget" className={link}>Витрати за функціями →</Link>
        </Panel>
      </div>
    </div>
  </>;
}
