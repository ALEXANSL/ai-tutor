import Link from "next/link";
import type { ShortList, ShortListItem } from "@/lib/youtube-short";

/**
 * D-241 (Alex 2026-12-19 «в додатку я не бачу шортсів»): every Short in one place — on the channel,
 * still coming (and why it waits), and the ones that need a click on their lesson page.
 */
function Row({ item }: { item: ShortListItem }) {
  return <li className="flex flex-col gap-1 rounded-2xl border border-p-line bg-p-surface p-4 text-sm">
    <span className="text-xs font-bold text-p-muted">{item.channel}</span>
    {item.videoId ? <a href={`https://www.youtube.com/shorts/${item.videoId}`} target="_blank" rel="noreferrer" className="font-bold text-p-primary">{item.title || item.lesson} ↗</a>
      : <span className="font-bold">{item.title || item.lesson}</span>}
    <Link href={`/parent/studio/presentations/${item.id}`} className="text-xs text-p-muted underline">З уроку: {item.lesson}</Link>
    {!item.videoId && <span className="text-xs">{item.status}</span>}
  </li>;
}

export function ShortsList({ list }: { list: ShortList }) {
  const empty = !list.onChannel.length && !list.coming.length && !list.problems.length;
  return <section className="mb-8" aria-label="Шортси">
    <h2 className="mb-1 text-xl font-bold">Шортси</h2>
    <p className="mb-3 text-sm text-p-muted">Після того як урок чи модуль курсу з’являється на каналі, команда сама вирізає з нього шортс і викладає його слідом. Шортси йдуть у спільній денній черзі каналу, тому виходять поступово, по кілька на добу.</p>
    {empty && <p className="text-sm text-p-muted">Шортсів ще немає.</p>}
    {list.problems.length > 0 && <><h3 className="mb-2 font-bold text-p-danger">Потребують уваги ({list.problems.length})</h3>
      <ul className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.problems.map(item => <Row key={item.id} item={item} />)}</ul></>}
    {list.coming.length > 0 && <><h3 className="mb-2 font-bold">Готуються й чекають черги ({list.coming.length})</h3>
      <ul className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.coming.map(item => <Row key={item.id} item={item} />)}</ul></>}
    {list.onChannel.length > 0 && <><h3 className="mb-2 font-bold">Уже на YouTube ({list.onChannel.length})</h3>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.onChannel.map(item => <Row key={item.id} item={item} />)}</ul></>}
    {list.skipped > 0 && <p className="mt-3 text-xs text-p-muted">Ще з {list.skipped} уроків шортса не буде: команда не знайшла моменту, вартого окремого ролика.</p>}
  </section>;
}
