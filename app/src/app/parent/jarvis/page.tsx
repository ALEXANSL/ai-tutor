import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { listSessions } from "@/server/brainstorm/service";
import { getBudget } from "@/server/ai/store";
import { allowance, priorities } from "@/lib/jarvis";
import { displayTitle, type BrainstormState } from "@/lib/brainstorm";
import { STATE_LABEL } from "@/components/parent/brainstorm/labels";
import { PageTitle, Panel, parentButton } from "../ui";

export const dynamic = "force-dynamic";
const link = "inline-flex min-h-12 items-center font-bold text-p-primary";
const dollars = (n: number) => new Intl.NumberFormat("uk-UA", { style: "currency", currency: "USD" }).format(n);

export default async function JarvisPage() {
  const { familyId } = await requireParentAccess();
  const [rooms, budget] = await Promise.all([
    listSessions(familyId).then(priorities).catch(() => null),
    getBudget(familyId).catch(() => null),
  ]);
  const meter = budget && allowance(budget.spentUsd, budget.limitUsd);
  return <>
    <Link className={link} href="/parent">← До огляду</Link>
    <PageTitle action={<Link href="/parent/brainstorm?new=1#new" className={parentButton}>Нова тема</Link>}>
      JARVIS · Спільна робота
    </PageTitle>
    <div className="grid gap-x-5 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Panel title="Продовжити обговорення">
          {!rooms ? <p role="status">Не вдалося прочитати обговорення. Онови сторінку.</p> : <>
            <p className="mb-2 text-sm text-p-muted">Поточних серед останніх 500 тем — {rooms.active}. На паузі — {rooms.waiting}.</p>
            {!rooms.recent.length && <p>Немає поточних обговорень. Відкрий архів або створи нову тему.</p>}
            {rooms.recent.map(s => <Link key={s.id} id={"room-" + s.id} href={"/parent/brainstorm/" + s.id + "?origin=jarvis"}
              className="block scroll-mt-20 border-t border-p-line py-4 hover:text-p-primary">
              <strong className="block wrap-anywhere">{displayTitle(s) || "Без назви"}</strong>
              <span className="text-sm text-p-muted">{STATE_LABEL[s.state as BrainstormState] ?? "Стан невідомий"} · Раундів — {s.round}</span>
            </Link>)}
          </>}
          <div className="flex flex-wrap justify-between gap-2">
            <Link href="/parent/brainstorm" className={link}>Усі обговорення</Link>
            <Link href="/parent/brainstorm?view=archive" className={link}>Архів рішень →</Link>
          </div>
        </Panel>
      </div>
      <div>
        <Panel title="Бюджет AI-Tutor">
          {meter && budget ? <>
            <p role="status" className={meter.percent >= 75 ? "font-bold text-p-danger" : "font-bold"}>{meter.status}</p>
            <p className="my-2 text-2xl font-bold">{dollars(meter.remaining)} залишилось</p>
            <progress className="w-full" aria-label="Використано місячного бюджету" value={meter.percent} max={100} />
            <p className="text-sm">{budget.month} · {dollars(budget.spentUsd)} з {dollars(budget.limitUsd)}</p>
          </> : <p role="status">Дані бюджету недоступні. Перевір підключення й онови сторінку.</p>}
          <p className="mt-2 text-sm text-p-muted">На час відкриття сторінки. Ліміти підписок Codex і Claude та баланс API тут не враховано.</p>
          <Link href="/parent/budget" className={link}>Витрати за функціями →</Link>
        </Panel>
        <Panel title="Робочі розділи">
          <div className="grid"><Link href="/parent/notifications" className={link}>Сповіщення</Link>
            <Link href="/parent/studio" className={link}>Майстерня уроків</Link>
            <Link href="/parent/youtube" className={link}>YouTube</Link></div>
        </Panel>
      </div>
    </div>
  </>;
}
