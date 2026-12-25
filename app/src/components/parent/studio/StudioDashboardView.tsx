import Link from "next/link";
import type { DashboardItem, StudioDashboard } from "@/lib/studio-dashboard";
import { withReturnTo } from "@/lib/return-to";
import { AttentionActions } from "./AttentionActions";
import type { PrepQueueView } from "@/server/studio/prep-queue";

const FROM = "/parent/studio";
const SHOWN = 12;
const usd = (value: number) => `$${value >= 10 || Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2)}`;

function Progress({ progress }: { progress: NonNullable<DashboardItem["progress"]> }) {
  const steps = progress.steps.length;
  // Finished steps plus the part of the current one that is known.
  const part = progress.count && progress.count.total ? progress.count.done / progress.count.total : 0.3;
  const percent = Math.round(Math.min(0.97, (progress.active + part) / Math.max(1, steps)) * 100);
  return <div className="space-y-1">
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Прогрес підготовки" className="h-2.5 overflow-hidden rounded-full bg-p-bg">
      <div className="h-full rounded-full bg-p-primary transition-[width]" style={{ width: `${percent}%` }} />
    </div>
    <p className="text-xs text-p-muted">Крок {Math.min(steps, progress.active + 1)} з {steps}: {progress.steps[progress.active] ?? ""}{progress.count ? ` · ${progress.count.label}: ${progress.count.done} з ${progress.count.total}` : ""}</p>
    <p className="text-xs">{progress.detail}</p>
  </div>;
}

function Card({ item, actions }: { item: DashboardItem; actions?: boolean }) {
  const link = <Link href={withReturnTo(item.href, FROM)} className={`flex flex-col gap-2 p-4 ${actions ? "" : "h-full rounded-2xl border border-p-line bg-p-surface hover:border-p-primary"}`}>
      <span className="text-xs font-semibold text-p-muted">{item.subject} · {item.kind === "presentation" ? "презентація" : item.kind === "course" ? "курс" : "урок"}</span>
      <span className="break-words font-bold">{item.title}</span>
      <span className="text-sm font-semibold text-p-primary">{item.status}</span>
      {item.note && <span className="text-xs">{item.note}</span>}
      {item.duplicate && <span className="text-xs font-semibold text-p-muted">Уже є інша версія цього уроку — цю можна видалити.</span>}
      {item.progress && <Progress progress={item.progress} />}
    </Link>;
  return <li className="min-w-0">
    {actions && item.kind !== "course" ? <div className="flex h-full flex-col justify-between rounded-2xl border border-p-line bg-p-surface hover:border-p-primary">{link}<AttentionActions id={item.id} kind={item.kind === "presentation" ? "presentation" : "lesson"} title={item.title} /></div> : link}
  </li>;
}

function Section({ id, title, hint, items, more, empty, actions }: { id: string; title: string; hint: string; items: DashboardItem[]; more?: { href: string; label: string }; empty: string; actions?: boolean }) {
  return <section id={id} aria-labelledby={`${id}-title`} className="mb-8 scroll-mt-4">
    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2"><h2 id={`${id}-title`} className="text-xl font-bold">{title} <span className="text-p-muted">({items.length})</span></h2>
      {more && items.length > 0 && <Link href={more.href} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">{more.label} →</Link>}</div>
    <p className="mb-3 text-sm text-p-muted">{hint}</p>
    {items.length ? <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.slice(0, SHOWN).map(item => <Card key={`${item.kind}-${item.id}`} item={item} actions={actions} />)}</ul>
      : <p className="rounded-2xl border border-dashed border-p-line p-4 text-sm text-p-muted">{empty}</p>}
    {items.length > SHOWN && <p className="mt-2 text-sm text-p-muted">Показано {SHOWN} найновіших з {items.length}.</p>}
  </section>;
}

/** D-189: «Огляд» — the first screen of the Майстерня (Alex 2026-12-13). */
export function StudioDashboardView({ dashboard, queue, budget }: {
  dashboard: StudioDashboard; queue: PrepQueueView | null;
  budget: { monthlyUsd: number; spent: number; reserved: number } | null;
}) {
  const tiles = [
    { href: "#working", label: "Готуються зараз", value: dashboard.working.length },
    { href: "#ready", label: "Готові — переглянь", value: dashboard.ready.length },
    { href: "#attention", label: "Потрібна твоя увага", value: dashboard.attention.length, warn: dashboard.attention.length > 0 },
    { href: "/parent/studio/presentations", label: "Уже бачить дитина", value: dashboard.published },
    { href: "/parent/youtube", label: "Уже на YouTube", value: dashboard.onYouTube },
  ];
  const queueReady = queue ? queue.items.filter(item => item.state && ["ready", "published", "needs_changes"].includes(item.state)).length : 0;
  return <div>
    <ul aria-label="Коротко" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{tiles.map(tile => <li key={tile.label}>
      <Link href={tile.href} className={`flex min-h-24 flex-col justify-between rounded-2xl border bg-p-surface p-4 hover:border-p-primary ${tile.warn ? "border-p-danger" : "border-p-line"}`}>
        <span className="text-sm font-bold text-p-muted">{tile.label}</span><span className={`text-3xl font-bold ${tile.warn ? "text-p-danger" : ""}`}>{tile.value}</span>
      </Link></li>)}</ul>
    <div className="mb-8 flex flex-wrap gap-3 text-sm">
      {queue && <Link href="/parent/studio?tab=week" className="inline-flex min-h-11 items-center rounded-xl border border-p-line bg-p-surface px-3 font-bold">Остання черга тижня: готово {queueReady} з {queue.items.length} →</Link>}
      {budget && <Link href="/parent/studio?tab=week#limit" className="inline-flex min-h-11 items-center rounded-xl border border-p-line bg-p-surface px-3 font-bold">Ліміт підготовки цього місяця: {usd(budget.spent)}{budget.reserved ? ` (+${usd(budget.reserved)} готується)` : ""} з {usd(budget.monthlyUsd)} →</Link>}
    </div>
    <Section id="attention" title="Потрібна твоя увага" hint="Лише те, з чим агенти не впораються без тебе. «Перезапустити» продовжить з місця зупинки, «Видалити» прибере непотрібну чернетку (наприклад, якщо ти вже створив новий урок)." items={dashboard.attention} empty="Від тебе нічого не потрібно." actions />
    {dashboard.leftovers.length > 0 && <Section id="leftovers" title="Старі зупинені копії" hint="Ці уроки вже зроблено заново. Копії нічому не заважають; їх можна видалити." items={dashboard.leftovers} empty="" actions />}
    {dashboard.paused.length > 0 && <Section id="paused" title="На паузі" hint="Модулі курсів, які ти зупинив сам. Вони не зламані й нікуди не зникнуть: відкрий курс, щоб продовжити." items={dashboard.paused} empty="" />}
    <Section id="working" title="Готуються зараз" hint="Можна закрити сторінку: уроки готуються самі, а прогрес оновлюється автоматично." items={dashboard.working} empty="Зараз нічого не готується. Обери уроки в «Розкладі тижня» або створи новий урок." />
    <Section id="ready" title="Готові — переглянь і опублікуй" hint="Дитина побачить урок лише після публікації. Те, що вже на YouTube, сюди не потрапляє; курси для дорослих ідуть на YouTube кнопкою на сторінці курсу." items={dashboard.ready} more={{ href: "/parent/studio/presentations?filter=unpublished", label: "Опублікувати кілька одразу" }} empty="Нових готових уроків поки немає." />
  </div>;
}
