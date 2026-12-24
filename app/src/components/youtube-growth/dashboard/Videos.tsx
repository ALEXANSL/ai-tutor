"use client";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Overview, VideoCard } from "@/lib/youtube-growth/contracts";
import type { View } from "@/lib/youtube-growth/view";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { Field, Note, button, card, field } from "../ui";
import { METRIC_NAME, cellOf, show } from "./cells";
import { VideoCosts } from "../reports/Costs";
import { Retention } from "../retention/Retention";
import { Failed } from "./OverviewPanel";
import { LANGUAGE, NO_GROUP, Origin, type OnLinked } from "./Origin";

const PAGE = 50;
const FORMAT: Record<VideoCard["format"], string> = { long: "Повне відео", short: "Short", unknown: "Формат невідомий" };
const COLUMNS = ["views", "minutesWatched", "averageViewDuration"] as const;
const tag = "inline-block rounded-lg border border-p-line bg-p-bg px-2 py-0.5 text-xs font-bold";

function rowsOf(data: Overview) {
  const { videos } = data.sections, cards = new Map(data.cards.map(c => [c.videoId, c])), links = new Map(data.links?.map(l => [l.videoId, l]));
  if (videos.state !== "ok" || videos.report.profile !== "video") return [];
  const { report } = videos;
  return report.rows.map(r => {
    const info = cards.get(r.videoId), link = links.get(r.videoId) ?? null, value = (m: (typeof COLUMNS)[number]) => cellOf(report, r, m)?.value ?? null;
    return { id: r.videoId, title: info?.title ?? (link?.lessonTitle || `Відео ${r.videoId}`), link, format: info?.format ?? "unknown" as const, views: value("views"), minutesWatched: value("minutesWatched"), averageViewDuration: value("averageViewDuration") };
  });
}

/** `link` builds an address and the click handler that opens it without a new request. */
export type LinkTo = (patch: Partial<View>) => { href: string; onClick: (e: MouseEvent) => void };

export function Videos({ data, view, link, change, focusId, onFocused }: { data: Overview; view: View; link: LinkTo; change: (patch: Partial<View>) => void; focusId: string; onFocused: () => void }) {
  const all = rowsOf(data), { videos } = data.sections, kids = data.kind === "kids";
  const groups = [...new Set(all.flatMap(v => v.link?.group ?? []))].sort((a, b) => a.localeCompare(b, "uk")), loose = all.some(v => !v.link?.group), unknown = data.links === null;
  // Without our catalogue a filter by subject would hide videos for no reason.
  const group = unknown ? "" : view.group, lang = unknown ? "" : view.lang;
  const list = all.filter(v => (!view.format || v.format === view.format) && (!group || (group === NO_GROUP ? !v.link?.group : v.link?.group === group)) && (!lang || v.link?.language === lang)).sort((a, b) => view.sort === "title" ? a.title.localeCompare(b.title, "uk") : (b[view.sort] ?? -1) - (a[view.sort] ?? -1));
  const [limit, setLimit] = useState(() => Math.max(PAGE, Math.ceil((list.findIndex(v => v.id === focusId) + 1) / PAGE) * PAGE));
  // Back from a video: the same place in the list.
  useEffect(() => { if (!focusId) return; document.getElementById(`growth-video-${focusId}`)?.focus(); onFocused(); }, [focusId, onFocused]);
  if (videos.state === "failed") return <Failed section={videos} what="Відео" />;
  const lock = unknown ? { disabled: true, "aria-describedby": "growth-lock" } : {};
  return <div className="grid min-w-0 gap-4">
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))] gap-3">
      <Field label="Формат"><select className={field} value={view.format} onChange={e => change({ format: e.target.value as View["format"] })}><option value="">Усі формати</option>{(["long", "short", "unknown"] as const).map(f => <option key={f} value={f}>{FORMAT[f]}</option>)}</select></Field>
      <Field label={kids ? "Предмет" : "Курс"}><select className={field} {...lock} value={group} onChange={e => change({ group: e.target.value })}><option value="">Усі</option>{group && group !== NO_GROUP && !groups.includes(group) && <option value={group}>{group}</option>}{groups.map(g => <option key={g} value={g}>{g}</option>)}{(loose || group === NO_GROUP) && <option value={NO_GROUP}>{kids ? "Без предмета" : "Без курсу"}</option>}</select></Field>
      <Field label="Мова"><select className={field} {...lock} value={lang} onChange={e => change({ lang: e.target.value as View["lang"] })}><option value="">Усі</option>{(["uk", "en"] as const).map(l => <option key={l} value={l}>{LANGUAGE[l]}</option>)}</select></Field>
      <Field label="Спершу"><select className={field} value={view.sort} onChange={e => change({ sort: e.target.value as View["sort"] })}><option value="views">Більше переглядів</option><option value="minutesWatched">Більше часу перегляду</option><option value="title">За назвою</option></select></Field>
    </div>
    <p id="growth-lock" className="text-[13px] text-p-muted">{unknown ? `Список уроків застосунку зараз не прочитався, тому фільтри «${kids ? "Предмет" : "Курс"}» і «Мова» недоступні. Числа це не змінює.` : `${kids ? "Предмет" : "Курс"} і мову беремо з уроків застосунку. Формат YouTube не повідомляє: його визначаємо за нашими уроками й тривалістю.`}</p>
    {list.length ? <><table className="block w-full text-sm md:table"><caption className="sr-only">Відео каналу за період</caption>
      <thead className="hidden md:table-header-group"><tr className="border-b border-p-line text-left text-[13px] text-p-muted"><th scope="col" className="p-2">Відео</th>{COLUMNS.map(m => <th key={m} scope="col" className="p-2 text-right">{METRIC_NAME[m]}</th>)}</tr></thead>
      <tbody className="block md:table-row-group">{list.slice(0, limit).map(v => <tr key={v.id} className="mb-3 block rounded-2xl border border-p-line p-3 md:table-row md:border-0 md:border-b">
        <th scope="row" className="block text-left font-normal md:table-cell md:p-2"><a id={`growth-video-${v.id}`} {...link({ video: v.id })} className="inline-flex min-h-11 items-center font-bold break-words text-p-primary">{v.title}</a><span className="flex flex-wrap gap-1"><span className={tag}>{FORMAT[v.format]}</span>{v.link?.group && <span className={tag}>{v.link.group}</span>}{v.link?.language === "en" && <span className={tag}>EN</span>}</span></th>
        {COLUMNS.map(m => <td key={m} className="flex justify-between gap-3 py-1 tabular-nums md:table-cell md:p-2 md:text-right"><span className="text-p-muted md:hidden">{METRIC_NAME[m]}</span>{show(m, v[m])}</td>)}
      </tr>)}</tbody></table>
      {list.length > limit && <div><button type="button" className={button} onClick={() => setLimit(limit + PAGE)}>Показати ще {Math.min(PAGE, list.length - limit)}</button></div>}
      <p className="text-[13px] text-p-muted" role="status">{videos.report.rowScope === "top" ? "Тут 200 відео з найбільшою кількістю переглядів за період, а не весь канал." : "Тут усі відео, які дивились за цей період."} Показано {Math.min(limit, list.length)} з {list.length}.</p></>
      : <div className={card}><p>{all.length ? "За цими фільтрами відео немає." : "За цей період жодного відео в статистиці немає."}</p>{all.length > 0 && <button type="button" className={`${button} mt-3`} onClick={() => change({ format: "", group: "", lang: "" })}>Скинути фільтри</button>}</div>}
  </div>;
}

export function VideoDetail({ data, view, link, canManage, onLinked }: { data: Overview; view: View; link: LinkTo; canManage: boolean; onLinked: OnLinked }) {
  const title = useRef<HTMLHeadingElement>(null), all = rowsOf(data), found = all.find(v => v.id === view.video);
  useEffect(() => title.current?.focus(), []);
  const back = <a {...link({ video: "" })} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← До списку відео</a>;
  if (data.sections.videos.state === "failed") return <div className="grid gap-4"><div>{back}</div><Failed section={data.sections.videos} what="Відео" /></div>;
  if (!found) return <div className="grid gap-4"><div>{back}</div><Note tone="warn" title="Цього відео немає в статистиці каналу">За вибраний період його не дивились, воно не потрапило до 200 найбільших або посилання веде на відео іншого каналу.</Note></div>;
  return <div className="grid min-w-0 gap-4"><div>{back}</div>
    <h2 ref={title} tabIndex={-1} className="text-xl font-bold break-words outline-none">{found.title}</h2>
    <p className="flex flex-wrap items-center gap-3"><span className={tag}>{FORMAT[found.format]}</span><a href={`https://www.youtube.com/watch?v=${found.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Відкрити на YouTube ↗</a>{GROWTH_FLAGS.editorial && <a {...link({ tab: "decisions" })} className={button}>Рішення про назву чи обкладинку</a>}</p>
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3">{COLUMNS.map(m => <div key={m} className={card}><dt className="text-[13px] font-bold text-p-muted">{METRIC_NAME[m]}</dt><dd className="text-[26px] font-bold tabular-nums">{show(m, found[m])}</dd>{found[m] === null && <dd className="text-[13px] text-p-muted">Google не віддав цього числа.</dd>}</div>)}</dl>
    <Origin kind={data.kind} videoId={found.id} link={found.link} unavailable={data.links === null} canManage={canManage} onLinked={onLinked} related={found.link?.lessonId ? all.filter(v => v.id !== found.id && v.link?.lessonId === found.link!.lessonId).map(v => ({ id: v.id, title: v.title, format: FORMAT[v.format], to: link({ video: v.id }) })) : []} />
    <Retention kind={data.kind} videoId={found.id} period={data.period} />
    {GROWTH_FLAGS.reports && <VideoCosts kind={data.kind} videoId={found.id} />}
  </div>;
}
