import { z } from "zod";

/**
 * Exact drawings from data (audit of 2026-12-31). The models used to write the pixels of a number line,
 * a thermometer or a circle by hand, and no check could see that «−3» stood in a wrong place. Now they
 * name WHAT is drawn (from −5 to 5, a point at −3), and this code computes every coordinate, so a
 * drawing cannot disagree with its numbers. Pure geometry, no I/O; the result is the same «svg +
 * labels» every other part of the app already draws.
 */
export const FIGURE_KINDS = ["number_line", "thermometer", "parts", "circle", "disc", "pie", "rectangle", "grid", "plane", "angle", "triangle", "cuboid", "sets"] as const;
export const FIGURE_ITEMS = ["point", "open_point", "segment", "jump", "ray_right", "ray_left", "part", "radius", "diameter", "chord", "center"] as const;
export const FIGURE_COLORS = ["orange", "blue", "yellow", "green", "purple", "red", "grey"] as const;

export const figureSchema = z.object({
  kind: z.enum(FIGURE_KINDS),
  title: z.string(),
  /** Numbers as they are written in the lesson: "−3", "2,5", "3/4", "1 1/2"; "" when not needed. */
  min: z.string(), max: z.string(), step: z.string(),
  items: z.array(z.object({ as: z.enum(FIGURE_ITEMS), label: z.string(), value: z.string(), to: z.string(), color: z.enum(FIGURE_COLORS) })),
});
export type ExactFigure = z.infer<typeof figureSchema>;
type Item = ExactFigure["items"][number];

export interface FigureLabel { text: string; x: number; y: number; /** A number under an axis: small, no chip, never moved. */ tick?: boolean; /** x is the left edge of the text (a legend, a row name). */ left?: boolean }
export interface DrawnFigures { svg: string; labels: FigureLabel[]; width: number; height: number; problems: string[] }

const HEX: Record<Item["color"], string> = { orange: "#FF7A50", blue: "#3BA9FF", yellow: "#FFC53D", green: "#3DBE7B", purple: "#8B6CF0", red: "#E5484D", grey: "#8A8580" };
const INK = "#2B2A28", SOFT = "#B9B3AA";
export const FIGURES_MAX = 3;
const W = 800;

/** «−3,5», «3/4», «1 1/2», «20 %», «5 см» → a number; undefined when it is not one. */
export function figureNumber(text: string): number | undefined {
  const clean = text.replace(/[−–—]/gu, "-").replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d|\s*\/))/gu, "$1").replace(/,/gu, ".").trim();
  const m = clean.match(/^([+-]?)\s*(?:(\d+)\s+)?(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?(?![\d.])/u);
  if (!m) return undefined;
  const bottom = m[4] === undefined ? 1 : Number(m[4]);
  if (!bottom || (m[2] !== undefined && m[4] === undefined)) return undefined;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2] ?? 0) + Number(m[3]) / bottom);
}
export const figureText = (n: number) => String(Math.round(n * 1000) / 1000).replace("-", "−").replace(".", ",");
const r = (n: number) => Math.round(n * 10) / 10;

const line = (x1: number, y1: number, x2: number, y2: number, color = INK, width = 5, dash = "") =>
  `<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" stroke="${color}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
const dot = (x: number, y: number, color: string, open = false, size = 12) =>
  `<circle cx="${r(x)}" cy="${r(y)}" r="${size}" fill="${open ? "#FFFFFF" : color}" stroke="${open ? color : "#FFFFFF"}" stroke-width="${open ? 5 : 3}"/>`;
const arrow = (x: number, y: number, dx: number, dy: number, color = INK, a = 20, b = 11) => {
  return `<polygon points="${r(x)},${r(y)} ${r(x - dx * a - dy * b)},${r(y - dy * a + dx * b)} ${r(x - dx * a + dy * b)},${r(y - dy * a - dx * b)}" fill="${color}" stroke="${color}" stroke-width="2"/>`;
};
const sector = (cx: number, cy: number, radius: number, from: number, to: number, attrs: string) => {
  if (to - from >= 359.99) return `<circle cx="${cx}" cy="${cy}" r="${radius}" ${attrs}/>`;
  const p = (deg: number) => { const a = (deg - 90) * Math.PI / 180; return `${r(cx + radius * Math.cos(a))},${r(cy + radius * Math.sin(a))}`; };
  return `<path d="M${cx},${cy} L${p(from)} A${radius},${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${p(to)} Z" ${attrs}/>`;
};
/** The room a label needs, in units of the 800-wide box shown at its smallest (5.3 inches). */
const room = (text: string, small = false) => (small ? 8 : 34) + [...text].length * (small ? 17 : 22);

class Problem extends Error {}
const num = (text: string, what: string) => { const n = figureNumber(text); if (n === undefined) throw new Problem(`${what}: «${text}» — не число.`); return n; };

/** A round step that gives 4–12 divisions. */
function niceStep(span: number) {
  const raw = span / 10, power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(k => k * power).find(s => s >= raw - 1e-9)!;
}

/** The scale of an axis: it always holds every number that must stand on it. */
function axis(figure: ExactFigure, values: number[]) {
  let min = figure.min.trim() ? num(figure.min, "min") : Math.min(0, ...values), max = figure.max.trim() ? num(figure.max, "max") : Math.max(0, ...values);
  if (min > max) [min, max] = [max, min];
  const span0 = Math.max(max, ...values) - Math.min(min, ...values);
  if (!(span0 > 0)) throw new Problem("Шкала не має довжини: дай різні min і max.");
  let step = figure.step.trim() ? Math.abs(num(figure.step, "step")) : niceStep(span0);
  if (!step || span0 / step > 40) step = niceStep(span0);
  const low = Math.min(min, ...values), high = Math.max(max, ...values);
  // The marks start at the lower end, so 3 … 4 with step 0,1 keeps its ends.
  while (min > low + 1e-9) min -= step;
  while (max < high - 1e-9) max += step;
  const ticks = Array.from({ length: Math.floor((max - min) / step + 1e-6) + 1 }, (_, i) => Math.round((min + i * step) * 1e6) / 1e6);
  return { min, max, step, ticks };
}
/** Marks with thirds or sevenths are not written as endless decimals. */
const short = (n: number) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;

interface Part { svg: string; labels: FigureLabel[]; height: number }

function numberLine(figure: ExactFigure): Part {
  const nums = figure.items.map(item => ({ item, a: num(item.value, item.label || "позначка"), b: item.as === "segment" || item.as === "jump" ? num(item.to, item.label || "кінець відрізка") : undefined }));
  const { min, max, ticks } = axis(figure, nums.flatMap(n => [n.a, ...(n.b === undefined ? [] : [n.b])]));
  const left = 60, right = W - 75, x = (v: number) => left + (v - min) / (max - min) * (right - left);
  // Rows above the line: jumps, then labelled segments, each on a level of its own.
  const spans = nums.filter(n => n.b !== undefined).map(n => ({ ...n, lo: Math.min(n.a, n.b!), hi: Math.max(n.a, n.b!) })).sort((p, q) => (p.hi - p.lo) - (q.hi - q.lo));
  const levels: { lo: number; hi: number }[][] = [];
  const level = new Map(spans.map(s => {
    const half = Math.max(0, (room(s.item.label) - (x(s.hi) - x(s.lo))) / 2);
    const box = { lo: x(s.lo) - half, hi: x(s.hi) + half };
    let i = levels.findIndex(row => row.every(o => box.hi < o.lo + 4 || o.hi < box.lo + 4));
    if (i < 0) { i = levels.length; levels.push([]); }
    levels[i]!.push(box);
    return [s.item, i] as const;
  }));
  // A number that stands between the marks is written above its point: under the line it would hide its neighbours.
  // Under a jump the names of the points stand below the numbers: above the line they covered the arrow itself.
  const below = nums.some(n => n.item.as === "jump");
  const onMark = (v: number) => short(v) && (below || ticks.some(t => Math.abs(t - v) < 1e-6));
  const same = (n: { item: Item; a: number }) => { const own = figureNumber(n.item.label); return !n.item.label.trim() || (own !== undefined && Math.abs(own - n.a) < 1e-6 && /^[\d\s.,/+−–-]+$/u.test(n.item.label.trim())); };
  const written = (n: { item: Item; a: number }) => n.item.label.trim() || (/\//u.test(n.item.value) ? n.item.value.trim().replace(/^-/u, "−") : figureText(n.a));
  const points = nums.filter((n, i) => n.b === undefined && (!same(n) || !onMark(n.a)) && nums.findIndex(o => o.b === undefined && o.a === n.a && written(o) === written(n)) === i);
  const tagRow: { lo: number; hi: number; up: number }[] = [];
  // The name of a ray («додатні») belongs to the whole ray: over its start it named the point there instead.
  const ray = (n: { item: Item }) => n.item.as === "ray_right" || n.item.as === "ray_left";
  const middle = (n: { item: Item; a: number }) => (x(n.a) + (n.item.as === "ray_right" ? W - 30 : 30)) / 2;
  const tags = [...points].sort((p, q) => p.a - q.a).map(p => {
    const named = ray(p) && !same(p), from = named ? middle(p) : x(p.a);
    const text = written(p), half = room(text) / 2, at = Math.min(Math.max(from, half), W - half);
    let up = 0; while (tagRow.some(o => o.up === up && at - half < o.hi && o.lo < at + half)) up++;
    tagRow.push({ lo: at - half, hi: at + half, up });
    return { text, at, x: named ? undefined : from, up };
  });
  const underHeight = below && tags.length ? 66 * (Math.max(...tags.map(t => t.up)) + 1) : 0;
  const tagHeight = tags.length && !below ? 30 + 64 * (Math.max(...tags.map(t => t.up)) + 1) : 0;
  const y = 40 + levels.length * 88 + tagHeight;
  let svg = line(30, y, W - 30, y, INK, 5) + arrow(W - 22, y, 1, 0);
  const labels: FigureLabel[] = [];
  const marked = new Set(nums.filter(n => n.item.as !== "segment" && n.item.as !== "jump").map(n => Math.round(n.a * 1e6)));
  // Only as many numbers under the line as there is room for; the marked ones and zero come first.
  const taken: [number, number][] = [];
  const write = (v: number, text: string) => { const half = room(text, true) / 2 + 3, at = x(v); if (taken.some(([lo, hi]) => at - half < hi && lo < at + half)) return; taken.push([at - half, at + half]); labels.push({ text, x: r(at), y: y + 46, tick: true }); };
  for (const n of nums) if (n.b === undefined && onMark(n.a)) write(n.a, same(n) ? written(n) : figureText(n.a));
  for (const n of spans) for (const [v, t] of [[n.a, n.item.value], [n.b!, n.item.to]] as const) if (!marked.has(Math.round(v * 1e6))) write(v, /\//u.test(t) ? t.trim().replace(/^-/u, "−") : figureText(v));
  if (min <= 0 && max >= 0) write(0, "0");
  // A step of 1/4 or 1/3 is written in the same fractions as the lesson does.
  const parts = figure.step.match(/\/\s*(\d+)\s*$/u), base = parts ? Number(parts[1]) : 0;
  const tickText = (t: number) => { const top = Math.round(t * base); if (!base || Math.abs(top / base - t) > 1e-5 || top % base === 0) return figureText(t); const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a, g = gcd(Math.abs(top), base); return `${top < 0 ? "−" : ""}${Math.abs(top) / g}/${base / g}`; };
  const free = ticks.filter(t => base > 1 || short(t)), widest = Math.max(...free.map(t => room(tickText(t), true))) + 6;
  const every = Math.max(1, Math.ceil(widest / ((right - left) / Math.max(1, ticks.length - 1))));
  free.forEach(t => { if (Math.round((t - (min <= 0 && max >= 0 ? 0 : min)) / (ticks[1]! - ticks[0]! || 1)) % every === 0) write(t, tickText(t)); });
  for (const t of ticks) svg += line(x(t), y - 14, x(t), y + 14, t === 0 ? INK : "#5E5A55", t === 0 ? 6 : 4);
  for (const n of nums) {
    const color = HEX[n.item.color];
    if (n.item.as === "ray_right" || n.item.as === "ray_left") {
      const end = n.item.as === "ray_right" ? W - 30 : 30;
      svg += line(x(n.a), y, end, y, color, 12) + arrow(n.item.as === "ray_right" ? W - 16 : 16, y, n.item.as === "ray_right" ? 1 : -1, 0, color);
    }
    if (n.b === undefined) continue;
    const up = y - tagHeight - 40 - level.get(n.item)! * 88, a = x(n.a), b = x(n.b);
    if (n.item.as === "jump") {
      // The head points along the curve and stops above the dot of its point, never under it.
      const dotted = (v: number) => nums.some(o => o.b === undefined && Math.abs(o.a - v) < 1e-6), tip = y - (dotted(n.b) ? 20 : 8), start = y - (dotted(n.a) ? 20 : 8);
      const cx = (a + b) / 2, cy = up - 62, long = Math.hypot(b - cx, tip - cy) || 1, dx = (b - cx) / long, dy = (tip - cy) / long;
      svg += `<path d="M${r(a)},${r(start)} Q${r(cx)},${r(cy)} ${r(b - dx * 20)},${r(tip - dy * 20)}" fill="none" stroke="${color}" stroke-width="6"/>` + arrow(b, tip, dx, dy, color, 32, 15);
      if (n.item.label.trim()) labels.push({ text: n.item.label.trim(), x: r((a + b) / 2), y: r((y - 18 + up - 62) / 2 - 24) });
    } else {
      svg += line(a, up, b, up, color, 9) + line(a, up - 12, a, up + 12, color, 5) + line(b, up - 12, b, up + 12, color, 5) + line(a, up + 12, a, y - 14, color, 3, "8 8") + line(b, up + 12, b, y - 14, color, 3, "8 8");
      if (n.item.label.trim()) labels.push({ text: n.item.label.trim(), x: r((a + b) / 2), y: up - 36 });
    }
  }
  for (const t of tags) {
    if (below) { labels.push({ text: t.text, x: r(t.at), y: y + 42 + 64 * (t.up + 1) }); continue; }
    const top = y - 30 - 64 * t.up - 30;
    if (t.x !== undefined) svg += line(t.x, top + 20, t.x, y - 12, SOFT, 3);
    labels.push({ text: t.text, x: r(t.at), y: top });
  }
  // A ray starts with a filled point unless the slide asks for its own one there: «x > 0» has an empty point at zero.
  const own = (n: { item: Item; a: number }) => ray(n) && nums.some(o => (o.item.as === "point" || o.item.as === "open_point") && Math.abs(o.a - n.a) < 1e-9);
  for (const n of nums) if (n.b === undefined && !own(n)) svg += dot(x(n.a), y, HEX[n.item.color], n.item.as === "open_point", 14);
  return { svg, labels, height: y + 80 + underHeight };
}

function thermometer(figure: ExactFigure): Part {
  if (!figure.items.length || figure.items.length > 5) throw new Problem("Термометрів має бути від 1 до 5.");
  const values = figure.items.map(item => num(item.value, item.label || "температура"));
  const { min, max, ticks, step } = axis(figure, values);
  const top = 50, bottom = 430, y = (v: number) => bottom - (v - min) / (max - min) * (bottom - top);
  const gap = W / figure.items.length;
  const every = Math.max(1, Math.ceil(42 / ((bottom - top) / Math.max(1, ticks.length - 1))));
  let svg = "";
  const labels: FigureLabel[] = [];
  figure.items.forEach((item, i) => {
    const cx = gap * (i + 0.5), v = values[i]!, color = HEX[item.color];
    svg += `<rect x="${r(cx - 20)}" y="${top - 26}" width="40" height="${bottom - top + 60}" rx="20" fill="#F3F0EA" stroke="${INK}" stroke-width="4"/><circle cx="${r(cx)}" cy="${bottom + 52}" r="36" fill="${color}" stroke="${INK}" stroke-width="4"/>`
      + `<rect x="${r(cx - 10)}" y="${r(y(v))}" width="20" height="${r(bottom + 30 - y(v))}" fill="${color}" stroke="none"/>`;
    for (const t of ticks) {
      const main = Math.round(t / step) % every === 0;
      svg += line(cx + 20, y(t), cx + (main ? 44 : 34), y(t), t === 0 ? HEX.red : INK, t === 0 ? 6 : 3);
      if (main && Math.abs(t - v) > 1e-9 && Math.abs(y(t) - y(v)) > 26) labels.push({ text: figureText(t), x: r(cx + 78), y: r(y(t)), tick: true });
    }
    svg += line(cx - 24, y(v), cx - 44, y(v), color, 5);
    const reading = `${figureText(v)} °C`, many = figure.items.length > 2;
    // Side by side there is no room beside the tube: the reading stands under it.
    labels.push(many ? { text: reading, x: r(cx), y: bottom + 122 } : { text: reading, x: r(Math.max(room(reading) / 2, cx - 48 - room(reading) / 2)), y: r(y(v)) });
    if (item.label.trim() && figureNumber(item.label) !== v) labels.push({ text: item.label.trim(), x: r(cx), y: bottom + (many ? 180 : 122) });
  });
  return { svg, labels, height: bottom + (figure.items.length > 2 ? 218 : 160) };
}

/** Bars of the same scale: a whole and its parts, one row or several to compare. */
function partsBar(figure: ExactFigure): Part {
  const rows: { name: string; items: { item: Item; v: number }[] }[] = [];
  for (const item of figure.items) {
    const name = item.to.trim();
    let row = rows.find(o => o.name === name);
    if (!row) rows.push(row = { name, items: [] });
    const v = num(item.value, item.label || "частина");
    if (v <= 0) throw new Problem(`Частина «${item.label || item.value}» має бути більшою за нуль.`);
    row.items.push({ item, v });
  }
  if (figure.items.every(item => !item.label.trim())) throw new Problem("Частини смужки без підписів: напиши в label, що це і скільки.");
  if (!rows.length || rows.length > 4) throw new Problem("Смужок має бути від 1 до 4.");
  const given = figure.max.trim() ? num(figure.max, "max") : 0, sum = Math.max(...rows.map(row => row.items.reduce((s, p) => s + p.v, 0)));
  // «max: 9» for 5,6 and 2,9 is only a rounded edge of the scale: it drew a third, empty part that means nothing.
  const named = [figure.title, ...figure.items.flatMap(item => [item.label, item.to])].some(text => (text.match(/\d+(?:[.,]\d+)?/gu) ?? []).some(n => Math.abs(Number(n.replace(",", ".")) - given) < 1e-6));
  const rounded = !figure.step.trim() && figure.items.length > 1 && given > sum && given < sum * 1.15 && ![1, 100, 360].includes(given) && !named;
  const whole = rounded ? 0 : given, total = Math.max(whole, sum);
  const left = 40, width = W - 80, cell = figure.step.trim() ? Math.abs(num(figure.step, "step")) : 0;
  let svg = "", y = 10;
  const labels: FigureLabel[] = [];
  for (const row of rows) {
    if (row.name) { labels.push({ text: row.name, x: left, y: y + 30, left: true }); y += 64; }
    const outside = row.items.some(p => p.item.label.trim() && room(p.item.label.trim()) > p.v / total * width);
    // Labels that do not fit inside their part stand under it, in two rows by turns.
    let x = left, turn = 0;
    const under: { lo: number; hi: number; up: number }[] = [];
    if (whole) svg += `<rect x="${left}" y="${y}" width="${r(whole / total * width)}" height="96" fill="#FFFFFF" stroke="${INK}" stroke-width="4"/>`;
    for (const { item, v } of row.items) {
      const w = v / total * width, text = item.label.trim();
      svg += `<rect x="${r(x)}" y="${y}" width="${r(w)}" height="96" fill="${HEX[item.color]}" fill-opacity="0.75" stroke="${INK}" stroke-width="4"/>`;
      if (text && room(text) <= w) labels.push({ text, x: r(x + w / 2), y: y + 48 });
      else if (text) {
        const half = room(text) / 2, at = Math.min(Math.max(x + w / 2, half), W - half);
        let up = 0; while (under.some(o => o.up === up && at - half < o.hi && o.lo < at + half)) up++;
        under.push({ lo: at - half, hi: at + half, up }); turn = Math.max(turn, up);
        svg += line(x + w / 2, y + 96, x + w / 2, y + 112 + up * 62, SOFT, 3);
        labels.push({ text, x: r(at), y: y + 138 + up * 62 });
      }
      x += w;
    }
    const cells = cell > 0 ? Math.round(Math.max(whole, row.items.reduce((s, p) => s + p.v, 0)) / cell) : 0;
    if (cells > 1 && cells <= 60) for (let i = 1; i < cells; i++) svg += line(left + i * cell / total * width, y, left + i * cell / total * width, y + 96, INK, 3);
    y += 96 + (outside ? 72 + turn * 62 : 0) + 30;
  }
  return { svg, labels, height: y };
}

function circleFigure(figure: ExactFigure, disc: boolean): Part {
  const cx = W / 2, cy = 270, R = 230;
  let svg = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${disc ? HEX.yellow : "#FFFFFF"}"${disc ? ' fill-opacity="0.45"' : ""} stroke="${disc ? INK : HEX.blue}" stroke-width="${disc ? 4 : 9}"/>`;
  const labels: FigureLabel[] = [];
  let from = 0, center = false;
  const angles = { radius: [-40, 60, 150], diameter: [0, 60], chord: [0, 1] };
  const used = { radius: 0, diameter: 0, chord: 0 };
  for (const item of figure.items.filter(i => i.as === "part")) {
    if (/[%/]/u.test(item.value)) throw new Problem(`Сектор «${item.label || item.value}»: потрібні градуси, а не «${item.value}» (чверть круга — 90).`);
    const deg = num(item.value, item.label || "сектор");
    if (deg <= 0 || from + deg > 360.001) throw new Problem("Сектори разом більші за 360°.");
    svg += sector(cx, cy, R, from, from + deg, `fill="${HEX[item.color]}" fill-opacity="0.75" stroke="${INK}" stroke-width="4"`);
    const a = (from + deg / 2 - 90) * Math.PI / 180, inside = deg >= 50;
    if (item.label.trim()) labels.push({ text: item.label.trim(), x: r(cx + Math.cos(a) * (inside ? R * 0.6 : R + 20 + room(item.label) / 2)), y: r(cy + Math.sin(a) * (inside ? R * 0.6 : R + 36)) });
    from += deg;
  }
  for (const item of figure.items) {
    const color = HEX[item.color], text = item.label.trim();
    if (item.as === "center") { center = true; if (text) labels.push({ text, x: cx - 34, y: cy + 38 }); continue; }
    if (item.as !== "radius" && item.as !== "diameter" && item.as !== "chord") continue;
    // Beside coloured sectors the radius runs along the edge of the last one, over the empty part.
    const deg = item.as === "radius" && from > 0 && !used.radius++ ? from - 90 : angles[item.as][used[item.as]++ % angles[item.as].length]!;
    if (item.as === "chord") {
      const y = cy + (deg ? -1 : 1) * R * 0.62, half = Math.sqrt(R * R - (R * 0.62) ** 2);
      svg += line(cx - half, y, cx + half, y, color, 8) + dot(cx - half, y, color, false, 9) + dot(cx + half, y, color, false, 9);
      if (text) labels.push({ text, x: cx, y: r(y + (deg ? -36 : 36)) });
      continue;
    }
    const a = deg * Math.PI / 180, dx = Math.cos(a) * R, dy = Math.sin(a) * R;
    svg += item.as === "diameter" ? line(cx - dx, cy - dy, cx + dx, cy + dy, color, 8) + dot(cx - dx, cy - dy, color, false, 9) : line(cx, cy, cx + dx, cy + dy, color, 8);
    svg += dot(cx + dx, cy + dy, color, false, 9);
    center = true;
    if (text && item.as === "radius" && from > 0) { const side = (deg + (from < 330 ? 24 : 0)) * Math.PI / 180; labels.push({ text, x: r(cx + Math.cos(side) * R * 0.62), y: r(cy + Math.sin(side) * R * 0.62) }); }
    else if (text) labels.push(item.as === "diameter" ? { text, x: r(cx - dx * 0.5 + Math.sin(a) * 36), y: r(cy - dy * 0.5 - Math.cos(a) * 36) } : { text, x: r(cx + dx * 0.55 + (Math.sin(a) < 0 ? -1 : 1) * Math.sin(a) * -(20 + room(text) / 3)), y: r(cy + dy * 0.55 + (Math.sin(a) < 0 ? -34 : 34)) });
  }
  if (center) svg += dot(cx, cy, INK, false, 10);
  return { svg, labels, height: 540 };
}

function pie(figure: ExactFigure): Part {
  const parts = figure.items.map(item => ({ item, v: num(item.value, item.label || "частка") }));
  const total = parts.reduce((s, p) => s + p.v, 0);
  if (parts.length < 2 || parts.some(p => p.v <= 0)) throw new Problem("Круговій діаграмі потрібні щонайменше дві частки, більші за нуль.");
  // A whole that is not whole would be stretched to the full circle without a word.
  const wholes = parts.map(p => /%/u.test(p.item.value) ? 100 : /°/u.test(p.item.value) ? 360 : /\d\s*\/\s*\d/u.test(p.item.value) ? 1 : 0);
  if (wholes.some(w => w !== wholes[0])) throw new Problem("Частки кругової діаграми записано в різних одиницях: пиши всі у відсотках, усі в градусах або всі дробами.");
  if (wholes[0] && wholes.every(w => w === wholes[0]) && Math.abs(total - wholes[0]) > wholes[0] * 0.011) throw new Problem(`Частки кругової діаграми разом дають ${figureText(total)}, а мають дати ціле (${wholes[0]}): додай решту окремою часткою.`);
  if (parts.length > 8) throw new Problem("На круговій діаграмі не більше 8 часток.");
  // The names stand in a legend at the side, so they never cover each other.
  const cy = 250, R = 220, cx = 240;
  let svg = "", from = 0;
  const labels: FigureLabel[] = [], gap = Math.min(70, 480 / parts.length), top = cy - gap * (parts.length - 1) / 2;
  parts.forEach(({ item, v }, i) => {
    const deg = v / total * 360, color = HEX[item.color];
    svg += sector(cx, cy, R, from, from + deg, `fill="${color}" stroke="#FFFFFF" stroke-width="5"`);
    const text = item.label.trim() || item.value.trim(), y = top + i * gap;
    svg += `<rect x="490" y="${r(y - 18)}" width="36" height="36" rx="6" fill="${color}" stroke="none"/>`;
    labels.push({ text, x: 536, y: r(y), left: true });
    const a = (from + deg / 2 - 90) * Math.PI / 180;
    if (deg >= 24) labels.push({ text: item.value.trim(), x: r(cx + Math.cos(a) * R * 0.66), y: r(cy + Math.sin(a) * R * 0.66) });
    from += deg;
  });
  return { svg, labels, height: 500 };
}

function rectangle(figure: ExactFigure): Part {
  const [a, b] = figure.items;
  if (!a || !b) throw new Problem("Прямокутнику потрібні дві сторони: items[0] — ширина, items[1] — висота.");
  const w = num(a.value, "ширина"), h = num(b.value, "висота");
  if (w <= 0 || h <= 0) throw new Problem("Сторони мають бути більші за нуль.");
  const left = room(b.label.trim() || b.value) + 12, scale = Math.min((W - left - 40) / w, 420 / h), pw = w * scale, ph = h * scale, x = left + (W - left - 40 - pw) / 2, y = 20;
  let svg = `<rect x="${r(x)}" y="${y}" width="${r(pw)}" height="${r(ph)}" fill="${HEX.yellow}" fill-opacity="0.4" stroke="${INK}" stroke-width="5"/>`;
  const cell = figure.step.trim() ? Math.abs(num(figure.step, "step")) : 0;
  if (cell && w / cell <= 40 && h / cell <= 40) {
    for (let i = 1; i * cell < w - 1e-9; i++) svg += line(x + i * cell * scale, y, x + i * cell * scale, y + ph, "#8A8580", 2);
    for (let i = 1; i * cell < h - 1e-9; i++) svg += line(x, y + i * cell * scale, x + pw, y + i * cell * scale, "#8A8580", 2);
  }
  svg += line(x, y + ph, x + pw, y + ph, HEX[a.color], 9) + line(x, y, x, y + ph, HEX[b.color], 9);
  const labels: FigureLabel[] = [{ text: a.label.trim() || a.value, x: r(x + pw / 2), y: r(y + ph + 42) }, { text: b.label.trim() || b.value, x: r(x - room(b.label.trim() || b.value) / 2 - 6), y: r(y + ph / 2) }];
  const inner = figure.items[2]?.label.trim();
  if (inner) labels.push({ text: inner, x: r(x + pw / 2), y: r(y + ph / 2) });
  return { svg, labels, height: y + ph + 80 };
}

/** Equal cells, so many of them coloured: a hundred square, tenths, objects of a set. */
function grid(figure: ExactFigure): Part {
  const cells = figure.max.trim() ? Math.round(num(figure.max, "max")) : 100;
  if (cells < 2 || cells > 200) throw new Problem("Клітинок має бути від 2 до 200.");
  const cols = figure.step.trim() ? Math.round(num(figure.step, "step")) : cells === 100 ? 10 : Math.ceil(Math.sqrt(cells * 1.6));
  const rows = Math.ceil(cells / cols), size = Math.min(700 / cols, 440 / rows), x0 = (W - cols * size) / 2;
  const counts = figure.items.map(item => ({ item, n: Math.round(num(item.value, item.label || "клітинки")) }));
  if (figure.items.some(item => { const n = num(item.value, item.label || "клітинки"); return n <= 0 || !Number.isInteger(n) || /[%/]/u.test(item.value); })) throw new Problem(`Зафарбовані клітинки задають цілим числом (1/4 з ${cells} — це ${figureText(cells / 4)}).`);
  if (counts.reduce((s, c) => s + c.n, 0) > cells) throw new Problem("Зафарбованих клітинок більше, ніж усіх.");
  const colors = counts.flatMap(c => Array.from({ length: c.n }, () => HEX[c.item.color]));
  let svg = "";
  for (let i = 0; i < cells; i++) svg += `<rect x="${r(x0 + (i % cols) * size)}" y="${r(10 + Math.floor(i / cols) * size)}" width="${r(size)}" height="${r(size)}" fill="${colors[i] ?? "#FFFFFF"}" stroke="#5E5A55" stroke-width="3"/>`;
  let x = 40, y = 10 + rows * size + 46;
  const labels: FigureLabel[] = [];
  for (const { item } of counts) {
    const text = item.label.trim(); if (!text) continue;
    if (x + 50 + room(text) > W) { x = 40; y += 62; }
    svg += `<rect x="${x}" y="${r(y - 18)}" width="36" height="36" rx="6" fill="${HEX[item.color]}" stroke="none"/>`;
    labels.push({ text, x: x + 44, y: r(y), left: true });
    x += 60 + room(text);
  }
  return { svg, labels, height: labels.length ? y + 36 : y - 20 };
}

function plane(figure: ExactFigure): Part {
  const pts = figure.items.map(item => ({ item, x: num(item.value, `x точки ${item.label}`), y: num(item.to, `y точки ${item.label}`) }));
  // The axes cross at 0, so 0 is always on them, whatever range was asked for.
  const end = (text: string, side: 1 | -1) => (figureNumber(text) ?? 0) * side > 0 ? "0" : text;
  const { min, max, ticks, step } = axis({ ...figure, min: end(figure.min, 1), max: end(figure.max, -1) }, pts.flatMap(p => [p.x, p.y]));
  const x0 = 130, size = 540, X = (v: number) => x0 + (v - min) / (max - min) * size, Y = (v: number) => 30 + size - (v - min) / (max - min) * size;
  const ox = X(Math.min(Math.max(0, min), max)), oy = Y(Math.min(Math.max(0, min), max));
  let svg = "";
  for (const t of ticks) svg += line(X(t), 30, X(t), 30 + size, "#E3DED5", 2) + line(x0, Y(t), x0 + size, Y(t), "#E3DED5", 2);
  svg += line(x0 - 14, oy, x0 + size + 30, oy) + arrow(x0 + size + 40, oy, 1, 0) + line(ox, 30 + size + 14, ox, 14) + arrow(ox, 4, 0, -1);
  const every = Math.max(1, Math.ceil(56 / (size / Math.max(1, ticks.length - 1))));
  const labels: FigureLabel[] = [{ text: "x", x: x0 + size + 50, y: r(oy + 34) }, { text: "y", x: r(ox - 40), y: 18 }];
  for (const t of ticks) if (t !== 0 && Math.round(t / step) % every === 0) labels.push({ text: figureText(t), x: r(X(t)), y: r(oy + 28), tick: true }, { text: figureText(t), x: r(ox - 30), y: r(Y(t)), tick: true });
  labels.push({ text: "0", x: r(ox - 20), y: r(oy + 28), tick: true });
  // «segment» joins this point with the one before it.
  pts.forEach((p, i) => { if (p.item.as === "segment" && pts[i - 1]) svg += line(X(pts[i - 1]!.x), Y(pts[i - 1]!.y), X(p.x), Y(p.y), HEX[p.item.color], 6); });
  for (const p of pts) {
    svg += line(X(p.x), Y(p.y), X(p.x), oy, HEX[p.item.color], 2, "7 7") + line(X(p.x), Y(p.y), ox, Y(p.y), HEX[p.item.color], 2, "7 7") + dot(X(p.x), Y(p.y), HEX[p.item.color], p.item.as === "open_point", 12);
    if (p.item.label.trim()) labels.push({ text: p.item.label.trim(), x: r(Math.min(X(p.x) + 14 + room(p.item.label) / 2, W - room(p.item.label) / 2)), y: r(p.y < 0 ? Y(p.y) + 36 : Math.max(24, Y(p.y) - 34)) });
  }
  return { svg, labels, height: size + 70 };
}

function angle(figure: ExactFigure): Part {
  const items = figure.items.length ? figure.items.slice(0, 3) : [];
  if (!items.length) throw new Problem("Куту потрібна міра: items[0].value — градуси.");
  const degs = items.map(item => num(item.value, item.label || "кут"));
  if (degs.some(d => d <= 0) || degs.reduce((s, d) => s + d, 0) > 360) throw new Problem("Міра кута має бути від 0 до 360°.");
  const total = degs.reduce((s, d) => s + d, 0), cx = total > 100 ? W / 2 : 180, up = 360, cy = up + 20, L = total > 100 ? 340 : 500;
  const p = (deg: number, len: number) => [cx + Math.cos(deg * Math.PI / 180) * len, cy - Math.sin(deg * Math.PI / 180) * len] as const;
  let svg = "", from = 0;
  const labels: FigureLabel[] = [];
  const low = Math.max(0, ...[180, 270, 360].filter(d => d < total + 1e-9 && d > 180).map(() => 1)) || total > 180 ? 1 : 0;
  items.forEach((item, i) => {
    const deg = degs[i]!, color = HEX[item.color], R = 90 + i * 14, [ax, ay] = p(from, R), [bx, by] = p(from + deg, R);
    svg += deg === 90 ? (() => { const [q1, q2] = [p(from, 48), p(from + 90, 48)], q3 = [q1[0] + q2[0] - cx, q1[1] + q2[1] - cy]; return `<polyline points="${r(q1[0])},${r(q1[1])} ${r(q3[0]!)},${r(q3[1]!)} ${r(q2[0])},${r(q2[1])}" fill="none" stroke="${color}" stroke-width="7"/>`; })()
      : `<path d="M${cx},${cy} L${r(ax)},${r(ay)} A${R},${R} 0 ${deg > 180 ? 1 : 0} 0 ${r(bx)},${r(by)} Z" fill="${color}" fill-opacity="0.45" stroke="${color}" stroke-width="5"/>`;
    const [tx, ty] = p(from + deg / 2, R + 44 + room(item.label || "00°") / 5);
    labels.push({ text: item.label.trim() || `${figureText(deg)}°`, x: r(tx), y: r(ty) });
    from += deg;
  });
  from = 0;
  for (const deg of [0, ...degs]) { from += deg; const reach = Math.min(L, Math.sin(from * Math.PI / 180) > 0.01 ? (cy - 10) / Math.sin(from * Math.PI / 180) : L), [ex, ey] = p(from, reach); svg += line(cx, cy, ex, ey, INK, 6); }
  svg += dot(cx, cy, INK, false, 10);
  return { svg, labels, height: cy + (low ? L + 20 : 50) };
}

function triangle(figure: ExactFigure): Part {
  if (figure.items.length < 3) throw new Problem("Трикутнику потрібні три сторони: основа, ліва, права.");
  const [a, b, c] = figure.items.slice(0, 3).map(item => num(item.value, item.label || "сторона")) as [number, number, number];
  if (!(a > 0 && b > 0 && c > 0 && a + b > c && a + c > b && b + c > a)) throw new Problem(`Трикутника зі сторонами ${[a, b, c].map(figureText).join(", ")} не існує.`);
  const px = (a * a + b * b - c * c) / (2 * a), py = Math.sqrt(Math.max(0, b * b - px * px));
  const lo = Math.min(0, px), hi = Math.max(a, px), scale = Math.min(520 / (hi - lo), 380 / py), ox = (W - (hi - lo) * scale) / 2 - lo * scale, y = 40 + py * scale;
  const P = { L: [ox, y], R: [ox + a * scale, y], T: [ox + px * scale, 40] } as const;
  let svg = `<polygon points="${[P.L, P.R, P.T].map(p => `${r(p[0])},${r(p[1])}`).join(" ")}" fill="${HEX.yellow}" fill-opacity="0.4" stroke="${INK}" stroke-width="6"/>`;
  const sides = [[P.L, P.R], [P.L, P.T], [P.T, P.R]] as const;
  const labels: FigureLabel[] = [];
  const mid = [(P.L[0] + P.R[0] + P.T[0]) / 3, (P.L[1] + P.R[1] + P.T[1]) / 3] as const;
  sides.forEach(([p, q], i) => {
    const item = figure.items[i]!, text = item.label.trim() || item.value.trim(), mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    svg += line(p[0], p[1], q[0], q[1], HEX[item.color], 8);
    let nx = q[1] - p[1], ny = p[0] - q[0]; const len = Math.hypot(nx, ny); nx /= len; ny /= len;
    if ((mx + nx - mid[0]) ** 2 + (my + ny - mid[1]) ** 2 < (mx - nx - mid[0]) ** 2 + (my - ny - mid[1]) ** 2) { nx = -nx; ny = -ny; }
    labels.push({ text, x: r(mx + nx * (20 + room(text) / 2 * Math.abs(nx) + 14)), y: r(my + ny * 40) });
  });
  // A right angle is marked where it really is.
  const corners = [[P.L, P.R, P.T], [P.R, P.L, P.T], [P.T, P.L, P.R]] as const;
  for (const [v, p, q] of corners) {
    const u = [p[0] - v[0], p[1] - v[1]] as const, w = [q[0] - v[0], q[1] - v[1]] as const, lu = Math.hypot(...u), lw = Math.hypot(...w);
    if (Math.abs((u[0] * w[0] + u[1] * w[1]) / lu / lw) < 1e-6) { const s = 32, m = [v[0] + u[0] / lu * s, v[1] + u[1] / lu * s], n = [v[0] + w[0] / lw * s, v[1] + w[1] / lw * s]; svg += `<polyline points="${r(m[0]!)},${r(m[1]!)} ${r(m[0]! + n[0]! - v[0])},${r(m[1]! + n[1]! - v[1])} ${r(n[0]!)},${r(n[1]!)}" fill="none" stroke="${INK}" stroke-width="5"/>`; }
  }
  return { svg, labels, height: y + 80 };
}

function cuboid(figure: ExactFigure): Part {
  if (figure.items.length < 3) throw new Problem("Паралелепіпеду потрібні три виміри: довжина, висота, ширина.");
  const [a, h, b] = figure.items.slice(0, 3).map(item => num(item.value, item.label || "вимір")) as [number, number, number];
  if (!(a > 0 && h > 0 && b > 0)) throw new Problem("Виміри мають бути більші за нуль.");
  const k = 0.5 * Math.SQRT1_2 * 1.3, scale = Math.min(500 / (a + b * k), 380 / (h + b * k)), w = a * scale, ph = h * scale, d = b * scale * k, x = (W - w - d) / 2, y = 20 + d;
  let svg = `<polygon points="${r(x)},${r(y)} ${r(x + d)},${r(y - d)} ${r(x + w + d)},${r(y - d)} ${r(x + w)},${r(y)}" fill="${HEX.blue}" fill-opacity="0.25" stroke="${INK}" stroke-width="5"/>`
    + `<polygon points="${r(x + w)},${r(y)} ${r(x + w + d)},${r(y - d)} ${r(x + w + d)},${r(y - d + ph)} ${r(x + w)},${r(y + ph)}" fill="${HEX.blue}" fill-opacity="0.45" stroke="${INK}" stroke-width="5"/>`
    + `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(ph)}" fill="${HEX.yellow}" fill-opacity="0.45" stroke="${INK}" stroke-width="5"/>`;
  svg += line(x + d, y - d + ph, x + d, y - d, "#8A8580", 3, "10 9") + line(x + d, y - d + ph, x, y + ph, "#8A8580", 3, "10 9") + line(x + d, y - d + ph, x + w + d, y - d + ph, "#8A8580", 3, "10 9");
  const t = figure.items.map(item => item.label.trim() || item.value.trim());
  svg += line(x, y + ph, x + w, y + ph, HEX[figure.items[0]!.color], 9) + line(x, y, x, y + ph, HEX[figure.items[1]!.color], 9) + line(x + w, y + ph, x + w + d, y - d + ph, HEX[figure.items[2]!.color], 9);
  return { svg, height: y + ph + 80, labels: [{ text: t[0]!, x: r(x + w / 2), y: r(y + ph + 42) }, { text: t[1]!, x: r(Math.max(room(t[1]!) / 2, x - room(t[1]!) / 2 - 8)), y: r(y + ph / 2) }, { text: t[2]!, x: r(Math.min(W - room(t[2]!) / 2, x + w + d / 2 + 20 + room(t[2]!) / 2)), y: r(y + ph - d / 2 + 26) }] };
}

/** Sets inside one another: items go from the inner one outwards; `value` lists what belongs only to it. */
function sets(figure: ExactFigure): Part {
  const n = figure.items.length;
  if (n < 2 || n > 4) throw new Problem("Вкладених множин має бути від 2 до 4.");
  const rowH = 92, H = 130 + n * rowH + 20, labels: FigureLabel[] = [];
  let svg = "";
  for (let i = n - 1; i >= 0; i--) {
    const item = figure.items[i]!, inset = (n - 1 - i) * 46, top = 10 + (n - 1 - i) * rowH, bottom = H - (n - 1 - i) * 16;
    svg += `<rect x="${20 + inset}" y="${top}" width="${W - 40 - inset * 2}" height="${bottom - top}" rx="46" fill="${HEX[item.color]}" fill-opacity="0.32" stroke="${HEX[item.color]}" stroke-width="6"/>`;
    labels.push({ text: item.label.trim(), x: 44 + inset, y: top + 44, left: true });
    if (item.value.trim()) labels.push({ text: item.value.trim(), x: r(Math.max(20 + inset + 50 + room(item.label) + room(item.value) / 2, W - 20 - inset - 30 - room(item.value) / 2)), y: i ? top + 44 : top + 44 + (room(item.label) + room(item.value) > W - 160 - inset * 2 ? 66 : 0) });
  }
  return { svg, labels, height: H + 10 };
}

const DRAW: Record<ExactFigure["kind"], (figure: ExactFigure) => Part> = {
  number_line: numberLine, thermometer, parts: partsBar, circle: f => circleFigure(f, false), disc: f => circleFigure(f, true), pie, rectangle, grid, plane, angle, triangle, cuboid, sets,
};

/** Draws the figures one under another. What cannot be drawn is named in `problems`, ready for the editor. */
export function drawFigures(figures: readonly ExactFigure[]): DrawnFigures {
  let svg = "", y = 20;
  const labels: FigureLabel[] = [], problems: string[] = [];
  for (const [i, figure] of figures.slice(0, FIGURES_MAX).entries()) {
    try {
      const part = DRAW[figure.kind](figure);
      if (figure.title.trim()) { labels.push({ text: figure.title.trim().slice(0, 60), x: W / 2, y: y + 24 }); y += 66; }
      svg += `<g transform="translate(0 ${r(y)})">${part.svg}</g>`;
      labels.push(...part.labels.map(label => ({ ...label, text: label.text.slice(0, 40), y: r(label.y + y) })));
      y += part.height + 16;
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      problems.push(`Рисунок ${i + 1} (${figure.kind}): ${error.message}`);
    }
  }
  return { svg, labels, width: W, height: Math.max(200, Math.ceil(y)), problems };
}
