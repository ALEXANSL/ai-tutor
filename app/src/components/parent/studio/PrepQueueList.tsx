import Link from "next/link";
import type { PrepQueueView } from "@/server/studio/prep-queue";
import { withReturnTo } from "@/lib/return-to";

const when = (iso: string) => new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kiev" }).format(new Date(iso));
const shortDate = (date: string) => date ? new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : "";

/** D-144: the latest launched queues with the live state of every lesson. */
export function PrepQueueList({ queues, from = null }: { queues: PrepQueueView[]; from?: string | null }) {
  if (!queues.length) return null;
  return <section aria-label="Запущені черги" className="mb-8 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">Запущені черги</h2><Link href="/parent/studio" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Увесь прогрес — в «Огляді» →</Link></div>
    {queues.map(queue => {
      const ready = queue.items.filter(item => item.state && ["ready", "published", "needs_changes"].includes(item.state)).length;
      const spent = queue.items.reduce((sum, item) => sum + item.spentUsd, 0);
      return <div key={queue.id} className="rounded-2xl border border-p-line bg-p-surface p-4">
        <p className="text-sm font-bold">Запущено {when(queue.createdAt)} · готово {ready} з {queue.items.length} · витрачено ${spent.toFixed(2)}</p>
        <ul className="mt-2 space-y-1 text-sm">{queue.items.map((item, index) => <li key={`${queue.id}-${index}`} className="flex flex-wrap gap-x-2 break-words">
          <span className="text-p-muted">{shortDate(item.date)}</span>
          {item.projectId ? <Link href={withReturnTo(`/parent/studio/${item.projectId}`, from)} className="font-bold text-p-primary">{item.label}</Link> : <span className="font-bold">{item.label}</span>}
          <span className="text-p-muted">· {item.error ?? item.stateLabel}</span>
        </li>)}</ul>
      </div>;
    })}
  </section>;
}
