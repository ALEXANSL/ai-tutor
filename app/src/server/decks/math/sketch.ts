import "server-only";
import sharp from "sharp";
import type { Sketch } from "@/lib/lesson-slide-plan";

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

/** True when the teacher drew something. */
export const hasSketch = (sketch?: Sketch) => !!sketch && !!cleanSketchSvg(sketch.svg);

/** The sketch as a PNG on white (2× for a sharp tablet picture) and its labels at 0–1 of the box. */
export async function renderSketch(sketch: Sketch) {
  const body = cleanSketchSvg(sketch.svg);
  if (!body) return undefined;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SKETCH_W * 2}" height="${SKETCH_H * 2}" viewBox="0 0 ${SKETCH_W} ${SKETCH_H}">`
    + `<rect width="${SKETCH_W}" height="${SKETCH_H}" fill="#FFFFFF"/><g fill="none" stroke="#2B2A28" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
  try {
    const bytes = await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
    const labels = sketch.labels
      .filter(l => l.text.trim() && Number.isFinite(l.x) && Number.isFinite(l.y))
      .slice(0, 10)
      .map(l => ({ name: l.text.trim().slice(0, 40), x: Math.min(1, Math.max(0, l.x / SKETCH_W)), y: Math.min(1, Math.max(0, l.y / SKETCH_H)) }));
    return { bytes, labels };
  } catch { return undefined; }
}
