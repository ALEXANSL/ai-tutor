"use client";
import { useEffect, useState } from "react";
import type { Cell, Kind, Metric, Report, StudioView } from "@/lib/youtube-growth/contracts";
import { G1, lowReach } from "@/lib/youtube-growth/decisions";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { dayName, readView, viewHref } from "@/lib/youtube-growth/view";
import { Field, Note, button, field } from "../ui";
import { ask } from "../api";
import { STUDIO_METRIC, studioValue } from "./words";

const PAGE = 50;
const rows = (r: Report | undefined) => (r?.rows ?? []) as { videoId?: string; date?: string; cells: Cell[] }[];

/** One saved set as it is in Studio, level by level. */
export function StudioSet({ kind, id }: { kind: Kind; id: string }) {
  const [view, setView] = useState<StudioView | null>(null), [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    void ask<StudioView>(`${kind}/imports/${id}`, { signal: c.signal }).then(a => { if (c.signal.aborted) return; if (!a.ok) setError(a.message); else if (a.data.kind === kind && a.data.id === id) setView(a.data); else setError("Дані належать іншому каналу, тому їх не показано."); }, () => undefined);
    return () => c.abort();
  }, [kind, id]);
  if (error) return <Note tone="bad" title="Не вдалося показати">{error}</Note>;
  if (!view) return <p role="status" className="text-sm">Завантажуємо…</p>;
  const of = (profile: Report["profile"]) => view.reports.find(r => r.profile === profile), total = of("studio_total"), videos = of("studio_videos"), days = of("studio_days"), chart = of("studio_chart");
  const main = total ?? videos ?? days ?? chart!, partial = main.warnings.includes("late_data") && main.coverage;
  return <div className="grid min-w-0 grid-cols-1 gap-4 rounded-xl border border-p-line p-3">
    <p className="text-[13px] text-p-muted">Джерело: файли YouTube Studio.{main.warnings.includes("manual_channel_match") && " Канал підтверджено вручну."}</p>
    {partial && <Note tone="warn" title="Дані неповні">Є лише дні {dayName(partial.from)} – {dayName(partial.to)}{partial.missingDays.length > 0 && `, усередині бракує: ${partial.missingDays.length}`}</Note>}
    {total && <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,130px),1fr))] gap-3">{total.columns.map((c, i) => <div key={c.metric}><dt className="text-[13px] text-p-muted">{STUDIO_METRIC[c.metric]}</dt><dd className="text-xl font-bold tabular-nums">{studioValue(c.metric, rows(total)[0]?.cells[i]?.value)}</dd></div>)}</dl>}
    {videos && <Table title="Відео" first="Відео" report={videos} name={r => view.titles[r.videoId!] ?? `Відео ${r.videoId}`} note={videos.rowScope === "top" ? "Studio вивантажує до 500 відео, це не весь канал." : undefined} sort decide={r => viewHref({ ...readView(new URLSearchParams({ kind, tab: "decisions" })), video: r.videoId! })} />}
    {days && <Table title="Дні каналу" first="День" report={days} name={r => dayName(r.date!)} />}
    {chart && <Table title="Дні вибраних відео" first="День і відео" report={chart} name={r => `${dayName(r.date!)}, ${view.titles[r.videoId!] ?? r.videoId}`} note="Лише відео, вибрані на графіку Studio, а не весь канал." />}
  </div>;
}

function Table({ title, first, report, name, note, sort, decide }: { title: string; first: string; report: Report; name: (r: { videoId?: string; date?: string }) => string; note?: string; sort?: boolean; decide?: (r: { videoId?: string }) => string }) {
  const [by, setBy] = useState<Metric>(report.columns[0]!.metric), [limit, setLimit] = useState(PAGE);
  const [low, setLow] = useState(false), [typed, setTyped] = useState({ impressions: String(G1.impressions), ctr: String(G1.ctr) });
  const at = report.columns.findIndex(c => c.metric === by), shows = report.columns.findIndex(c => c.metric === "impressions"), ctr = report.columns.findIndex(c => c.metric === "impressionsCtr"), canFilter = !!decide && shows >= 0 && ctr >= 0;
  const least = { impressions: Number(typed.impressions) || 0, ctr: Number(typed.ctr.replace(",", ".")) || 0 };
  const all = rows(report).filter(r => !low || lowReach({ impressions: r.cells[shows]?.value ?? null, ctr: r.cells[ctr]?.value ?? null }, least));
  const list = sort ? [...all].sort((a, b) => (b.cells[at]?.value ?? -Infinity) - (a.cells[at]?.value ?? -Infinity)) : all;
  return <section className="grid min-w-0 grid-cols-1 gap-2"><h4 className="font-bold">{title}</h4>{note && <p className="text-[13px] text-p-muted">{note}</p>}
    {sort && report.columns.length > 1 && <label className="flex flex-wrap items-center gap-2 text-[13px] font-bold">Спершу більше<select className="min-h-11 min-w-0 max-w-full rounded-xl border border-p-muted bg-p-surface px-3 text-[15px] font-normal" value={by} onChange={e => setBy(e.target.value as Metric)}>{report.columns.map(c => <option key={c.metric} value={c.metric}>{STUDIO_METRIC[c.metric]}</option>)}</select></label>}
    {canFilter && <div className="grid grid-cols-1 gap-2"><label className="flex min-h-11 items-center gap-3 text-sm font-bold"><input type="checkbox" className="size-5 shrink-0" checked={low} onChange={e => setLow(e.target.checked)} />Лише з низьким CTR обкладинки</label>
      {low && <><div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))] gap-3"><Field label="Показів від"><input inputMode="numeric" className={field} value={typed.impressions} onChange={e => setTyped({ ...typed, impressions: e.target.value })} /></Field><Field label="CTR нижче, %"><input inputMode="decimal" className={field} value={typed.ctr} onChange={e => setTyped({ ...typed, ctr: e.target.value })} /></Field></div>
        <p className="text-[13px] text-p-muted" role="status">Знайдено: {all.length}. Відео без цих чисел не показано. Для Shorts це правило не підходить: їх показують інакше.</p></>}</div>}
    <table className="block w-full text-sm lg:table"><caption className="sr-only">{title}</caption>
      <thead className="hidden lg:table-header-group"><tr className="border-b border-p-line text-left text-[13px] text-p-muted"><th scope="col" className="p-2">{first}</th>{report.columns.map(c => <th key={c.metric} scope="col" className="p-2 text-right">{STUDIO_METRIC[c.metric]}</th>)}</tr></thead>
      <tbody className="block lg:table-row-group">{list.slice(0, limit).map(r => <tr key={`${r.date}|${r.videoId}`} className="block border-b border-p-line py-2 lg:table-row lg:py-0">
        <th scope="row" className="block text-left font-normal break-words lg:table-cell lg:p-2">{name(r)}{GROWTH_FLAGS.editorial && decide && <a href={decide(r)} className="flex min-h-11 items-center text-[13px] font-bold text-p-primary">Записати рішення</a>}</th>
        {report.columns.map((c, i) => <td key={c.metric} className="flex flex-wrap justify-between gap-x-3 py-0.5 tabular-nums lg:table-cell lg:p-2 lg:text-right"><span className="text-p-muted lg:hidden">{STUDIO_METRIC[c.metric]}</span>{studioValue(c.metric, r.cells[i]?.value)}</td>)}</tr>)}</tbody></table>
    {list.length > limit && <div><button type="button" className={button} onClick={() => setLimit(limit + PAGE)}>Показати ще {Math.min(PAGE, list.length - limit)}</button></div>}
  </section>;
}
