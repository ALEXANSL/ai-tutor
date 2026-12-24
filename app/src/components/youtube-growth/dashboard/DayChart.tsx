"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { listDays, type Period } from "@/lib/youtube-growth/contracts/period";

import { dayName, number, type View } from "@/lib/youtube-growth/view";
import { METRIC_NAME, cellOf, show, type Section } from "./cells";

const HEIGHT = 200, LEFT = 44, RIGHT = 8, TOP = 8, BOTTOM = 24;
/** The value on the axis: hours for the watch time, as everywhere on the screen. */
const scaleOf = (metric: View["metric"], value: number) => metric === "minutesWatched" ? value / 60 : value;
export function axisStep(max: number, whole: boolean): number {
  const raw = Math.max(max, whole ? 1 : 0.1) / 4, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(n => n * power).find(s => s >= raw)!;
  return whole ? Math.max(1, step) : step;
}

/** One metric, one line. A day without data breaks the line, and the table holds the same numbers. */
export function DayChart({ section, period, metric, channel }: { section: Extract<Section, { state: "ok" }>; period: Period; metric: View["metric"]; channel: string }) {
  const { report } = section, box = useRef<HTMLDivElement>(null), tip = useId();
  const [width, setWidth] = useState(600);
  const [day, setDay] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => entry && setWidth(Math.max(120, Math.round(entry.contentRect.width))));
    watch.observe(box.current); return () => watch.disconnect();
  }, []);
  const rows = new Map(report.profile === "day" ? report.rows.map(r => [r.date, r]) : []);
  const points = listDays(period).map(date => ({ date, value: cellOf(report, rows.get(date), metric)?.value ?? null }));
  const values = points.flatMap(p => p.value === null ? [] : scaleOf(metric, p.value)), top = Math.max(0, ...values);
  const step = axisStep(top, metric !== "minutesWatched"), max = step * Math.max(1, Math.ceil(top / step - 1e-9));
  const x = (i: number) => LEFT + (width - LEFT - RIGHT) * (points.length > 1 ? i / (points.length - 1) : 0.5), y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - v / max);
  let line = "";
  const alone: number[] = [];
  points.forEach((p, i) => {
    if (p.value === null) return;
    const before = i > 0 && points[i - 1]!.value !== null, after = points[i + 1]?.value !== null && i + 1 < points.length;
    line += `${before ? "L" : "M"}${x(i).toFixed(1)} ${y(scaleOf(metric, p.value)).toFixed(1)}`;
    if (!before && !after) alone.push(i);
  });
  const labels = [...new Set(width < 240 ? [0, points.length - 1] : [0, Math.floor((points.length - 1) / 2), points.length - 1])];
  const say = (i: number) => { const p = points[i]!; return `${dayName(p.date)}: ${p.value === null ? "немає даних" : show(metric, p.value)}`; };
  const at = day === null ? null : Math.min(day, points.length - 1);
  const point = (e: PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); setDay(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - b.left) / b.width * width - LEFT) / (width - LEFT - RIGHT) * (points.length - 1))))); };
  const key = (e: KeyboardEvent) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!by) return; e.preventDefault(); setDay(Math.max(0, Math.min(points.length - 1, (at ?? points.length - 1 - by) + by))); };

  return <div ref={box} className="min-w-0">
    <p id={tip} aria-live="polite" className="min-h-6 text-[13px]">{at === null ? "Вибери день на графіку або клавішами ← →" : <b>{say(at)}</b>}</p>
    <svg viewBox={`0 0 ${width} ${HEIGHT}`} tabIndex={0} role="img" aria-describedby={tip} aria-label={`${METRIC_NAME[metric]} за днями, ${channel}. Таблиця з тими самими числами нижче.`}
      onPointerMove={point} onPointerDown={point} onKeyDown={key} className="block h-auto w-full touch-pan-y overflow-visible">
      {Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step).map(v => <g key={v}><line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} className="stroke-p-line" /><text x={LEFT - 8} y={y(v) + 4} textAnchor="end" className="fill-p-muted text-[12px]">{number(v)}</text></g>)}
      {labels.map(i => <text key={i} x={x(i)} y={HEIGHT - 4} textAnchor={points.length === 1 ? "middle" : i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} className="fill-p-muted text-[12px]">{dayName(points[i]!.date)}</text>)}
      <path d={line} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-p-primary" />
      {alone.map(i => <circle key={i} cx={x(i)} cy={y(scaleOf(metric, points[i]!.value!))} r={4} className="fill-p-primary" />)}
      {at !== null && <g><line x1={x(at)} x2={x(at)} y1={TOP} y2={HEIGHT - BOTTOM} className="stroke-p-muted" />{points[at]!.value !== null && <circle cx={x(at)} cy={y(scaleOf(metric, points[at]!.value!))} r={4} className="fill-p-primary stroke-p-surface" strokeWidth={2} />}</g>}
    </svg>
    <details className="mt-2"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Показати таблицею</summary>
      <table className="w-full text-sm tabular-nums"><caption className="sr-only">{METRIC_NAME[metric]} за днями, {channel}</caption><thead><tr className="border-b border-p-line text-left"><th scope="col" className="py-2">День</th><th scope="col" className="py-2 text-right">{METRIC_NAME[metric]}</th></tr></thead>
        <tbody>{points.map(p => <tr key={p.date} className="border-b border-p-line"><th scope="row" className="py-2 text-left font-normal">{dayName(p.date)}</th><td className="py-2 text-right">{p.value === null ? "— немає даних" : show(metric, p.value)}</td></tr>)}</tbody></table>
    </details>
  </div>;
}
