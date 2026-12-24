"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { slideAt, slidesBetween, type Retention, type Timeline } from "@/lib/youtube-growth/contracts/retention";
import { length, number } from "@/lib/youtube-growth/view";
import { button } from "../ui";

export interface Point { ratio: number; value: number | null; relative: number | null }
export function pointsOf(curve: Extract<Retention["curve"], { state: "ok" }>): Point[] {
  const { report } = curve, at = (m: string) => report.columns.findIndex(c => c.metric === m), watch = at("audienceWatchRatio"), relative = at("relativeRetention");
  if (report.profile !== "retention") return [];
  return report.rows.map(r => ({ ratio: r.elapsedRatio, value: r.cells[watch]?.value ?? null, relative: r.cells[relative]?.value ?? null })).sort((a, b) => a.ratio - b.ratio);
}

const HEIGHT = 200, LEFT = 48, RIGHT = 8, TOP = 8, BOTTOM = 24, BAND = 28;
const percent = (v: number) => `${number(Math.round(v * 100))}%`;
/** Google compares with videos of the same length: 0.5 is the middle. */
const compared = (v: number | null) => v === null ? "" : v > 0.55 ? "краще за більшість відео такої довжини" : v < 0.45 ? "гірше за більшість відео такої довжини" : "як у більшості відео такої довжини";

/** The curve on top, our slides as a separate scale below it. A gap in the curve stays a gap. */
export function Curve({ points, seconds, timeline, videoId }: { points: Point[]; seconds: number; timeline: Extract<Timeline, { state: "ok" }> | null; videoId: string }) {
  const box = useRef<HTMLDivElement>(null), tip = useId();
  const [width, setWidth] = useState(600), [chosen, setChosen] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => entry && setWidth(Math.max(120, Math.round(entry.contentRect.width))));
    watch.observe(box.current); return () => watch.disconnect();
  }, []);
  const top = Math.max(1, ...points.map(p => p.value ?? 0)), step = top > 2 ? Math.ceil(top / 4) : top > 1 ? 0.5 : 0.25, max = Math.ceil(top / step - 1e-9) * step;
  const x = (ratio: number) => LEFT + (width - LEFT - RIGHT) * ratio, y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - v / max);
  const line = points.map((p, i) => p.value === null ? "" : `${i && points[i - 1]!.value !== null ? "L" : "M"}${x(p.ratio).toFixed(1)} ${y(p.value).toFixed(1)}`).join("");
  const alone = points.filter((p, i) => p.value !== null && (points[i - 1]?.value ?? null) === null && (points[i + 1]?.value ?? null) === null);

  const ms = (ratio: number) => ratio * (timeline?.durationMs ?? seconds * 1000);
  const slidesOf = (i: number) => timeline ? slidesBetween(timeline, ms(points[i - 1]?.ratio ?? 0), ms(points[i]!.ratio)) : [];
  const name = (i: number) => `${i + 1}${timeline?.slides[i]?.heading ? ` «${timeline.slides[i]!.heading}»` : ""}`;
  const say = (i: number) => {
    const p = points[i]!, on = slidesOf(i);
    return `${length(p.ratio * seconds)}: ${p.value === null ? "немає даних" : percent(p.value)}${on.length ? `. ${on.length > 1 ? "Слайди" : "Слайд"} ${on.length > 3 ? `${on[0]! + 1}–${on.at(-1)! + 1}` : on.map(name).join(" і ")}` : timeline ? ". Заставка каналу" : ""}`;
  };
  const near = (ratio: number) => points.reduce((best, p, i) => Math.abs(p.ratio - ratio) < Math.abs(points[best]!.ratio - ratio) ? i : best, 0);
  const point = (e: PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); setChosen(near(((e.clientX - b.left) / b.width * width - LEFT) / (width - LEFT - RIGHT))); };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: (chosen ?? points.length) - 1, ArrowRight: (chosen ?? -1) + 1, Home: 0, End: points.length - 1 }[e.key];
    if (to === undefined) return; e.preventDefault(); setChosen(Math.max(0, Math.min(points.length - 1, to)));
  };
  /** The first point about this slide alone, else one that ends in it, else the nearest: a slide can be shorter than a step. */
  const toSlide = (i: number) => { const from = timeline!.slides[i]!.startMs, alone = points.findIndex((_, p) => slidesOf(p).join() === String(i)), inside = points.findIndex(p => slideAt(timeline!, ms(p.ratio)) === i); setChosen(alone >= 0 ? alone : inside >= 0 ? inside : near(from / timeline!.durationMs)); };
  const at = chosen === null ? null : Math.min(chosen, points.length - 1), now = at === null ? [] : slidesOf(at), bottom = HEIGHT + (timeline ? BAND : 0);

  return <div ref={box} className="grid min-w-0 grid-cols-1 gap-2">
    <div className="min-h-12 text-sm"><p id={tip} aria-live="polite">{at === null ? "Вибери місце на графіку або клавішами ← →" : <b className="break-words">{say(at)}</b>}</p>
      {at !== null && points[at]!.relative !== null && <p className="text-[13px] text-p-muted">{compared(points[at]!.relative)}</p>}</div>
    <svg viewBox={`0 0 ${width} ${bottom}`} tabIndex={0} role="img" aria-describedby={tip} aria-label="Скільки дивляться кожне місце відео. Таблиця з тими самими числами нижче."
      onPointerMove={point} onPointerDown={point} onKeyDown={key} className="block h-auto w-full touch-pan-y overflow-visible">
      {Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step).map(v => <g key={v}><line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} className={v === 1 && max > 1 ? "stroke-p-muted" : "stroke-p-line"} /><text x={LEFT - 8} y={y(v) + 4} textAnchor="end" className="fill-p-muted text-[12px]">{percent(v)}</text></g>)}
      <path d={line} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-p-primary" />
      {alone.map(p => <circle key={p.ratio} cx={x(p.ratio)} cy={y(p.value!)} r={4} className="fill-p-primary" />)}
      {timeline?.slides.map((s, i) => {
        const from = x(s.startMs / timeline.durationMs), to = x((timeline.slides[i + 1]?.startMs ?? timeline.durationMs) / timeline.durationMs), on = now.includes(i);
        return <g key={i}><rect x={from} y={HEIGHT - BOTTOM + 4} width={Math.max(1, to - from - 2)} height={20} rx={3} className={on ? "fill-p-primary" : "fill-p-line"} />{to - from > 24 && <text x={(from + to) / 2 - 1} y={HEIGHT - BOTTOM + 18} textAnchor="middle" className={`text-[12px] ${on ? "fill-white" : "fill-p-text"}`}>{i + 1}</text>}</g>;
      })}
      {(width < 240 ? [0, 1] : [0, 0.5, 1]).map(r => <text key={r} x={x(r)} y={bottom - 4} textAnchor={r === 0 ? "start" : r === 1 ? "end" : "middle"} className="fill-p-muted text-[12px]">{length(r * seconds)}</text>)}
      {at !== null && <g><line x1={x(points[at]!.ratio)} x2={x(points[at]!.ratio)} y1={TOP} y2={HEIGHT - BOTTOM} className="stroke-p-muted" />{points[at]!.value !== null && <circle cx={x(points[at]!.ratio)} cy={y(points[at]!.value!)} r={4} strokeWidth={2} className="fill-p-primary stroke-p-surface" />}</g>}
    </svg>
    {at !== null && <div><a href={`https://www.youtube.com/watch?v=${videoId}&t=${Math.max(0, Math.floor(ms(points[at - 1]?.ratio ?? 0) / 1000))}s`} target="_blank" rel="noreferrer" className={button}>Подивитися це місце на YouTube ↗</a></div>}
    {timeline && <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Перейти до слайда</summary>
      <ol className="grid">{timeline.slides.map((s, i) => <li key={i}><button type="button" aria-pressed={now.includes(i)} onClick={() => toSlide(i)} className={`flex min-h-11 w-full items-center gap-3 border-b border-p-line text-left text-sm ${now.includes(i) ? "font-bold" : ""}`}><span className="shrink-0 tabular-nums text-p-muted">{length(s.startMs / 1000)}</span><span className="min-w-0 break-words">{i + 1}. {s.heading ?? "Без заголовка"}</span></button></li>)}</ol></details>}
    <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Показати таблицею</summary>
      <table className="w-full text-sm tabular-nums"><caption className="sr-only">Утримання за часом відео</caption><thead><tr className="border-b border-p-line text-left"><th scope="col" className="py-2">Час</th>{timeline && <th scope="col" className="py-2">Слайд</th>}<th scope="col" className="py-2 text-right">Дивляться</th></tr></thead>
        <tbody>{points.map((p, i) => <tr key={p.ratio} className="border-b border-p-line"><th scope="row" className="py-2 text-left font-normal">{length(p.ratio * seconds)}</th>{timeline && <td className="py-2">{slidesOf(i).map(s => s + 1).join(", ") || "Заставка"}</td>}<td className="py-2 text-right">{p.value === null ? "— немає даних" : percent(p.value)}</td></tr>)}</tbody></table></details>
  </div>;
}
