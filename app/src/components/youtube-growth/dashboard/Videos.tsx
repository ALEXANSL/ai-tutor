"use client";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Overview, VideoCard } from "@/lib/youtube-growth/contracts";
import type { View } from "@/lib/youtube-growth/view";
import { Field, Note, button, card, field } from "../ui";
import { METRIC_NAME, cellOf, show } from "./cells";
import { Failed } from "./OverviewPanel";

const PAGE = 50;
const FORMAT: Record<VideoCard["format"], string> = { long: "Повне відео", short: "Short", unknown: "Формат невідомий" };
const COLUMNS = ["views", "minutesWatched", "averageViewDuration"] as const;
const tag = "inline-block rounded-lg border border-p-line bg-p-bg px-2 py-0.5 text-xs font-bold";

function rowsOf(data: Overview) {
  const { videos } = data.sections, cards = new Map(data.cards.map(c => [c.videoId, c]));
  if (videos.state !== "ok" || videos.report.profile !== "video") return [];
  const { report } = videos;
  return report.rows.map(r => {
    const info = cards.get(r.videoId), value = (m: (typeof COLUMNS)[number]) => cellOf(report, r, m)?.value ?? null;
    return { id: r.videoId, title: info?.title ?? `Відео ${r.videoId}`, format: info?.format ?? "unknown" as const, views: value("views"), minutesWatched: value("minutesWatched"), averageViewDuration: value("averageViewDuration") };
  });
}

/** `link` builds an address and the click handler that opens it without a new request. */
export type LinkTo = (patch: Partial<View>) => { href: string; onClick: (e: MouseEvent) => void };

export function Videos({ data, view, link, change, focusId, onFocused }: { data: Overview; view: View; link: LinkTo; change: (patch: Partial<View>) => void; focusId: string; onFocused: () => void }) {
  const all = rowsOf(data), { videos } = data.sections, kids = data.kind === "kids";
  const list = all.filter(v => !view.format || v.format === view.format).sort((a, b) => view.sort === "title" ? a.title.localeCompare(b.title, "uk") : (b[view.sort] ?? -1) - (a[view.sort] ?? -1));
  const [limit, setLimit] = useState(() => Math.max(PAGE, Math.ceil((list.findIndex(v => v.id === focusId) + 1) / PAGE) * PAGE));
  // Back from a video: the same place in the list.
  useEffect(() => { if (!focusId) return; document.getElementById(`growth-video-${focusId}`)?.focus(); onFocused(); }, [focusId, onFocused]);
  if (videos.state === "failed") return <Failed section={videos} what="Відео" />;
  const locked = <option value="">Усі</option>;
  return <div className="grid min-w-0 gap-4">
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))] gap-3">
      <Field label="Формат"><select className={field} value={view.format} onChange={e => change({ format: e.target.value as View["format"] })}><option value="">Усі формати</option>{(["long", "short", "unknown"] as const).map(f => <option key={f} value={f}>{FORMAT[f]}</option>)}</select></Field>
      <Field label={kids ? "Предмет" : "Курс"}><select className={field} disabled aria-describedby="growth-lock">{locked}</select></Field>
      <Field label="Мова"><select className={field} disabled aria-describedby="growth-lock">{locked}</select></Field>
      <Field label="Спершу"><select className={field} value={view.sort} onChange={e => change({ sort: e.target.value as View["sort"] })}><option value="views">Більше переглядів</option><option value="minutesWatched">Більше часу перегляду</option><option value="title">За назвою</option></select></Field>
    </div>
    <p id="growth-lock" className="text-[13px] text-p-muted">Фільтри «{kids ? "Предмет" : "Курс"}» і «Мова» з’являться, коли відео буде зв’язано з уроками застосунку. Формат YouTube не повідомляє: його визначаємо за нашими уроками й тривалістю.</p>
    {list.length ? <><table className="block w-full text-sm md:table"><caption className="sr-only">Відео каналу за період</caption>
      <thead className="hidden md:table-header-group"><tr className="border-b border-p-line text-left text-[13px] text-p-muted"><th scope="col" className="p-2">Відео</th>{COLUMNS.map(m => <th key={m} scope="col" className="p-2 text-right">{METRIC_NAME[m]}</th>)}</tr></thead>
      <tbody className="block md:table-row-group">{list.slice(0, limit).map(v => <tr key={v.id} className="mb-3 block rounded-2xl border border-p-line p-3 md:table-row md:border-0 md:border-b">
        <th scope="row" className="block text-left font-normal md:table-cell md:p-2"><a id={`growth-video-${v.id}`} {...link({ video: v.id })} className="inline-flex min-h-11 items-center font-bold break-words text-p-primary">{v.title}</a><br /><span className={tag}>{FORMAT[v.format]}</span></th>
        {COLUMNS.map(m => <td key={m} className="flex justify-between gap-3 py-1 tabular-nums md:table-cell md:p-2 md:text-right"><span className="text-p-muted md:hidden">{METRIC_NAME[m]}</span>{show(m, v[m])}</td>)}
      </tr>)}</tbody></table>
      {list.length > limit && <div><button type="button" className={button} onClick={() => setLimit(limit + PAGE)}>Показати ще {Math.min(PAGE, list.length - limit)}</button></div>}
      <p className="text-[13px] text-p-muted" role="status">{videos.report.rowScope === "top" ? "Тут 200 відео з найбільшою кількістю переглядів за період, а не весь канал." : "Тут усі відео, які дивились за цей період."} Показано {Math.min(limit, list.length)} з {list.length}.</p></>
      : <div className={card}><p>{all.length ? "За цим фільтром відео немає." : "За цей період жодного відео в статистиці немає."}</p>{all.length > 0 && <button type="button" className={`${button} mt-3`} onClick={() => change({ format: "" })}>Скинути фільтр</button>}</div>}
  </div>;
}

export function VideoDetail({ data, view, link }: { data: Overview; view: View; link: LinkTo }) {
  const title = useRef<HTMLHeadingElement>(null), found = rowsOf(data).find(v => v.id === view.video);
  useEffect(() => title.current?.focus(), []);
  const back = <a {...link({ video: "" })} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← До списку відео</a>;
  if (data.sections.videos.state === "failed") return <div className="grid gap-4"><div>{back}</div><Failed section={data.sections.videos} what="Відео" /></div>;
  if (!found) return <div className="grid gap-4"><div>{back}</div><Note tone="warn" title="Цього відео немає в статистиці каналу">За вибраний період його не дивились, воно не потрапило до 200 найбільших або посилання веде на відео іншого каналу.</Note></div>;
  return <div className="grid min-w-0 gap-4"><div>{back}</div>
    <h2 ref={title} tabIndex={-1} className="text-xl font-bold break-words outline-none">{found.title}</h2>
    <p className="flex flex-wrap items-center gap-3"><span className={tag}>{FORMAT[found.format]}</span><a href={`https://www.youtube.com/watch?v=${found.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Відкрити на YouTube ↗</a></p>
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3">{COLUMNS.map(m => <div key={m} className={card}><dt className="text-[13px] font-bold text-p-muted">{METRIC_NAME[m]}</dt><dd className="text-[26px] font-bold tabular-nums">{show(m, found[m])}</dd>{found[m] === null && <dd className="text-[13px] text-p-muted">Google не віддав цього числа.</dd>}</div>)}</dl>
    <section className={card}><h3 className="mb-1 text-lg font-bold">Де зупиняють перегляд</h3><p className="text-sm text-p-muted">Ще недоступно. Крива утримання з’явиться пізніше. Середня тривалість її не замінює.</p></section>
  </div>;
}
