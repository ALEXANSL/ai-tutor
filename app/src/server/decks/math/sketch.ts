import "server-only";
import sharp from "sharp";
import type { Sketch } from "@/lib/lesson-slide-plan";
import { drawFigures, figureNumber } from "@/lib/exact-figures";

/** D-165: maths drawings are written by the teacher as plain SVG shapes in an 800×600 box and drawn
 * by code: no paid picture, exact sizes, and labels as real slide text (the server has no fonts, so
 * SVG text is never drawn). Only simple shape elements and drawing attributes pass. */
export const SKETCH_W = 800, SKETCH_H = 600;
const ELEMENTS = new Set(["g", "line", "circle", "ellipse", "rect", "polygon", "polyline", "path"]);
const ATTRIBUTES = new Set(["x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "points", "d", "fill", "stroke",
  "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "stroke-opacity", "transform"]);
const SAFE_VALUE = /^[-#0-9a-zA-Z.,\s()%]*$/u;

/** The shapes of the sketch with everything else removed; "" when nothing drawable is left. */
export function cleanSketchSvg(svg: string): string {
  const out: string[] = [];
  const open: string[] = [];
  let shapes = 0;
  for (const m of svg.slice(0, 20000).matchAll(/<\s*(\/?)\s*([a-zA-Z]+)([^<>]*?)(\/?)\s*>/gu)) {
    const [, closing, rawName, attrs, selfClosing] = m;
    const name = rawName!.toLowerCase();
    if (!ELEMENTS.has(name)) continue;
    if (closing) {
      if (open.at(-1) === name) { open.pop(); out.push(`</${name}>`); }
      continue;
    }
    const kept: string[] = [];
    for (const a of attrs!.matchAll(/([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*["']([^"']*)["']/gu)) {
      const key = a[1]!.toLowerCase(), value = a[2]!;
      if (ATTRIBUTES.has(key) && SAFE_VALUE.test(value) && !/url|javascript|expression/iu.test(value)) kept.push(`${key}="${value}"`);
    }
    if (name !== "g") shapes++;
    if (selfClosing || name !== "g") out.push(`<${name} ${kept.join(" ")}/>`);
    else { open.push(name); out.push(`<g ${kept.join(" ")}>`); }
  }
  while (open.length) out.push(`</${open.pop()}>`);
  return shapes ? out.join("") : "";
}

export interface SketchLabel { name: string; x: number; y: number; tick?: boolean; left?: boolean }
const wrap = (body: string, x: number, y: number, w: number, h: number, scale: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}" viewBox="${x} ${y} ${w} ${h}">`
  + `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#FFFFFF"/><g fill="none" stroke="#2B2A28" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
const BARE = /^[+−–-]?\s*\d+(?:[.,]\d+)?(?:\/\d+)?$/u;
/** Half of the room a label takes in the 800-wide box, roughly: the real size depends on the slide. */
const half = (text: string) => 18 + [...text].length * 9;

/** The part of the box that is really drawn on. A small drawing in a corner used to leave the slide empty. */
async function drawnArea(body: string, labels: { text: string; x: number; y: number }[]) {
  const { info } = await sharp(Buffer.from(wrap(body, 0, 0, SKETCH_W, SKETCH_H, 1))).flatten({ background: "#FFFFFF" }).trim({ background: "#FFFFFF", threshold: 8 }).toBuffer({ resolveWithObject: true });
  const left = -(info.trimOffsetLeft ?? 0), top = -(info.trimOffsetTop ?? 0), PAD = 28;
  let x0 = Math.min(left, ...labels.map(l => l.x - half(l.text))) - PAD, x1 = Math.max(left + info.width, ...labels.map(l => l.x + half(l.text))) + PAD;
  let y0 = Math.min(top, ...labels.map(l => l.y - 30)) - PAD, y1 = Math.max(top + info.height, ...labels.map(l => l.y + 30)) + PAD;
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(SKETCH_W, x1); y1 = Math.min(SKETCH_H, y1);
  // Never blown up more than 1.6 times, never a thin strip.
  const grow = (a: number, b: number, least: number, most: number): [number, number] => { const add = Math.max(0, least - (b - a)) / 2, lo = Math.min(Math.max(0, a - add), Math.max(0, most - least)); return [lo, Math.min(most, Math.max(b + add, lo + least))]; };
  [x0, x1] = grow(x0, x1, SKETCH_W / 1.6, SKETCH_W);
  [y0, y1] = grow(y0, y1, (x1 - x0) / 3.4, SKETCH_H);
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

/** The drawing as a picture on white, cut to what is drawn, and its labels at 0–1 of it. */
export async function renderSketch(sketch: Sketch): Promise<{ bytes: Buffer; labels: SketchLabel[]; ratio: number } | undefined> {
  try {
    if (sketch.figures?.length) {
      const drawn = drawFigures(sketch.figures);
      if (!drawn.svg) return undefined;
      const bytes = await sharp(Buffer.from(wrap(drawn.svg, 0, 0, drawn.width, drawn.height, 2))).jpeg({ quality: 92 }).toBuffer();
      return { bytes, ratio: drawn.width / drawn.height, labels: drawn.labels.filter(l => l.text).map(l => ({ name: l.text, x: l.x / drawn.width, y: l.y / drawn.height, ...(l.tick ? { tick: true } : {}), ...(l.left ? { left: true } : {}) })) };
    }
    const body = cleanSketchSvg(sketch.svg);
    if (!body) return undefined;
    const labels = sketch.labels.filter(l => l.text.trim() && Number.isFinite(l.x) && Number.isFinite(l.y)).slice(0, 10).map(l => ({ ...l, text: l.text.trim().slice(0, 40) }));
    // Three and more bare numbers in one row are the numbers of an axis: they stay at their marks.
    const axisNumber = (l: { text: string; y: number }) => BARE.test(l.text) && labels.filter(o => BARE.test(o.text) && Math.abs(o.y - l.y) <= 6).length >= 3;
    const area = await drawnArea(body, labels).catch(() => ({ x: 0, y: 0, w: SKETCH_W, h: SKETCH_H }));
    const bytes = await sharp(Buffer.from(wrap(body, area.x, area.y, area.w, area.h, 2))).jpeg({ quality: 90 }).toBuffer();
    return { bytes, ratio: area.w / area.h, labels: labels.map(l => ({ name: l.text, x: Math.min(1, Math.max(0, (l.x - area.x) / area.w)), y: Math.min(1, Math.max(0, (l.y - area.y) / area.h)), ...(axisNumber(l) ? { tick: true } : {}) })) };
  } catch { return undefined; }
}

/** A row of numbers beside a drawn straight line: the scale the viewer reads. */
function scaleRow(sketch: Sketch): string | undefined {
  const numbers = sketch.labels.flatMap(l => /^[+−–-]?\s*\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?\s*(?:°C?|м|см|км)?$/u.test(l.text.trim()) ? [{ ...l, v: figureNumber(l.text)! }] : []);
  const lines = [...cleanSketchSvg(sketch.svg).matchAll(/<line ([^>]*)\/>/gu)].map(m => { const at = (k: string) => Number(m[1]!.match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`, "u"))?.[1] ?? 0); return { x1: at("x1"), x2: at("x2"), y1: at("y1"), y2: at("y2") }; });
  for (const flat of [true, false]) {
    const along = (l: { x: number; y: number }) => flat ? l.x : l.y, across = (l: { x: number; y: number }) => flat ? l.y : l.x;
    for (const first of numbers) {
      const row = numbers.filter(l => Math.abs(across(l) - across(first)) <= 12);
      const span = Math.max(...row.map(along)) - Math.min(...row.map(along));
      if (new Set(row.map(l => l.v)).size < 3 || span < 120) continue;
      const axis = lines.some(l => flat ? Math.abs(l.y1 - l.y2) < 2 && Math.abs(l.y1 - first.y) < 90 && Math.abs(l.x1 - l.x2) >= span * 0.95 : Math.abs(l.x1 - l.x2) < 2 && Math.abs(l.x1 - first.x) < 110 && Math.abs(l.y1 - l.y2) >= span * 0.95);
      if (!axis) continue;
      const n = row.length, mv = row.reduce((s, l) => s + l.v, 0) / n, mp = row.reduce((s, l) => s + along(l), 0) / n;
      const k = row.reduce((s, l) => s + (l.v - mv) * (along(l) - mp), 0) / row.reduce((s, l) => s + (l.v - mv) ** 2, 0);
      // A label may stand a little beside its mark; a real mistake moves it much further.
      const worst = row.map(l => ({ l, off: Math.abs(along(l) - mp - k * (l.v - mv)) })).sort((a, b) => b.off - a.off)[0]!;
      if (worst.off > Math.max(22, span * 0.05)) return `Шкала намальована неправильно: число «${worst.l.text.trim()}» стоїть не на своєму місці, однакові проміжки мають різну довжину.`;
    }
  }
  return undefined;
}

/** What is wrong with a drawing, seen by code: a figure that cannot be drawn, numbers out of place on a scale. */
export function sketchProblems(sketch: Sketch | undefined): { problem: string; fix: string } | undefined {
  if (!sketch) return undefined;
  if (sketch.figures?.length) {
    const { problems } = drawFigures(sketch.figures);
    return problems.length ? { problem: `Рисунок не намалювався. ${problems.join(" ")}`, fix: "Виправ числа в sketch.figures: кожне value — одне число («−3», «2,5», «3/4»)." } : undefined;
  }
  const wrong = sketch.svg.trim() ? scaleRow(sketch) : undefined;
  return wrong ? { problem: wrong, fix: "Заміни svg на sketch.figures: kind \"number_line\" (або \"thermometer\"), min, max, step і точки з їхніми числами. Координати порахує програма." } : undefined;
}
