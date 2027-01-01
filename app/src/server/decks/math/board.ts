import "server-only";
import sharp from "sharp";
import type { BoardLine } from "@/lib/lesson-slide-plan";
import { measuredWidth } from "../text-layout";
import { renderTex, type RenderedTex } from "./tex";
import { splitCyrillic } from "./board-text";

/** D-159: a maths slide is a page of a school notebook: a white sheet in light-blue squares with
 * the lines of the solution. Lines new on this slide (not on the previous slide of the same chain)
 * get a coral marker, so the child sees which step the voice is explaining; the answer is
 * highlighted like a teacher's underline. */
export interface BoardRow { note: string; after: string; tex?: RenderedTex; isNew: boolean; answer: boolean; source: string; h: number; noteW: number; afterW: number; /** The second line of a long note. */ more?: boolean }

const cache = new Map<string, Promise<RenderedTex | undefined>>();
function tex(value: string): Promise<RenderedTex | undefined> {
  if (!cache.has(value)) {
    if (cache.size > 400) cache.clear();
    cache.set(value, renderTex(value).catch(() => undefined));
  }
  return cache.get(value)!;
}

const NOTE_PT = 26;
export const BOARD_NOTE_PT = NOTE_PT;
const same = (a: BoardLine, b: BoardLine) => a.note.trim() === b.note.trim() && a.tex.trim() === b.tex.trim();

/** The rows of a board, measured at full size (the caller scales them into its box). */
export async function boardRows(lines: BoardLine[], previous: BoardLine[] = []): Promise<BoardRow[]> {
  return Promise.all(lines.map(async line => {
    // Words taken out of the formula (units like «(грн)») are written after it, in the slide font.
    const split = splitCyrillic(line.tex);
    const rendered = split.tex ? await tex(split.tex) : undefined;
    // A formula MathJax cannot read is written as plain text rather than ever failing the slide.
    const fallback = split.tex && !rendered ? split.tex.replace(/\\[a-zA-Z]+/gu, " ").replace(/[{}]/gu, "").replace(/\s+/gu, " ").trim() : "";
    const note = [line.note.trim(), fallback].filter(Boolean).join(" ");
    const after = split.words;
    const width = (text: string) => text ? measuredWidth(text, NOTE_PT) / 72 * 1.1 + 0.2 : 0;
    const h = Math.max(rendered?.h ?? 0, note || after ? 0.5 : 0) + 0.12;
    return { note, after, tex: rendered, source: rendered ? split.tex : "", isNew: !previous.some(p => same(p, line)), answer: /^\s*відповідь/iu.test(line.note), h, noteW: width(note), afterW: width(after) };
  }));
}

/** The squared-paper sheet, baked once per size (light blue squares of 0.25 inch, a red margin). */
const sheets = new Map<string, Promise<Buffer>>();
export function notebookSheet(w: number, h: number, px = 96) {
  const key = `${w}x${h}`;
  if (!sheets.has(key)) {
    const pw = Math.round(w * px), ph = Math.round(h * px), step = 0.25 * px, r = 0.3 * px;
    const lines: string[] = [];
    for (let x = step; x < pw; x += step) lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${ph}"/>`);
    for (let y = step; y < ph; y += step) lines.push(`<line x1="0" y1="${y}" x2="${pw}" y2="${y}"/>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><defs><clipPath id="c"><rect width="${pw}" height="${ph}" rx="${r}" ry="${r}"/></clipPath></defs>
      <g clip-path="url(#c)"><rect width="${pw}" height="${ph}" fill="#FFFFFF"/><g stroke="#CFE3F5" stroke-width="1.2">${lines.join("")}</g>
      <line x1="${pw - 0.55 * px}" y1="0" x2="${pw - 0.55 * px}" y2="${ph}" stroke="#F3A6A6" stroke-width="2"/></g></svg>`;
    sheets.set(key, sharp(Buffer.from(svg)).flatten({ background: "#FAF6EF" }).jpeg({ quality: 88 }).toBuffer());
  }
  return sheets.get(key)!;
}

/** How much the rows must shrink to fit `w`×`h` (a short board grows up to 1.25× for the tablet;
 * at least 0.55 so text stays readable). */
export function boardScale(rows: BoardRow[], w: number, h: number, least = 0.55) {
  const height = rows.reduce((sum, r) => sum + r.h, 0);
  const width = Math.max(0.1, ...rows.map(r => rowWidth(r, 1)));
  return Math.max(least, Math.min(1.25, h / Math.max(height, 0.1), w / width));
}

/** The places where a long chain «a = b = c» may go on the next line: before an «=» outside any brackets. */
export function equalsBreaks(tex: string): number[] {
  const out: number[] = [];
  let depth = 0;
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i]!;
    if (c === "\\") { i++; continue; }
    if ("{([".includes(c)) depth++;
    else if ("})]".includes(c)) depth--;
    else if (c === "=" && depth === 0 && tex.slice(0, i).trim()) out.push(i);
  }
  return out;
}

/** One long line used to shrink the whole board to tiny letters over an empty page, or ran off the sheet:
 * it is written in two lines instead (words, then the formula; a formula from its «=»), as long as the board gets bigger. */
export async function wrapLongNotes(rows: BoardRow[], w: number, h: number): Promise<BoardRow[]> {
  const width = (text: string) => measuredWidth(text, NOTE_PT) / 72 * 1.1 + 0.2;
  // Two lines of the same length gain nothing until both are wrapped, so the search goes on and keeps the best board seen.
  let now = rows, kept = rows;
  for (let step = 0; step < 10; step++) {
    if (boardScale(now, w, h, 0) >= 1) break;
    const at = now.reduce((best, r, i) => rowWidth(r, 1) > rowWidth(now[best]!, 1) ? i : best, 0), long = now[at]!;
    const options: BoardRow[][] = [], put = (...next: BoardRow[]) => options.push([...now.slice(0, at), ...next, ...now.slice(at + 1)]);
    const words = long.note.split(/\s+/u);
    if (long.tex) {
      if (long.note.length > 4) put({ ...long, tex: undefined, source: "", after: "", afterW: 0, h: 0.62 }, { ...long, note: "", noteW: 0, more: true });
      for (const cut of equalsBreaks(long.source)) {
        const [first, second] = await Promise.all([tex(long.source.slice(0, cut)), tex(long.source.slice(cut))]);
        if (first && second) put({ ...long, tex: first, source: long.source.slice(0, cut), after: "", afterW: 0, h: Math.max(first.h, long.note ? 0.5 : 0) + 0.12 }, { ...long, tex: second, source: long.source.slice(cut), note: "", noteW: 0, h: Math.max(second.h, long.after ? 0.5 : 0) + 0.12, more: true });
      }
    } else if (!long.after && words.length >= 4) {
      const cut = words.slice(1).reduce((best, _, i) => { const wide = (n: number) => Math.max(width(words.slice(0, n).join(" ")), width(words.slice(n).join(" "))); return wide(i + 1) < wide(best) ? i + 1 : best; }, 1);
      const [first, second] = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
      put({ ...long, note: first, noteW: width(first) }, { ...long, note: second, noteW: width(second), more: true });
    }
    const best = options.reduce<BoardRow[] | undefined>((a, b) => !a || boardScale(b, w, h, 0) > boardScale(a, w, h, 0) ? b : a, undefined);
    if (!best) break;
    now = best;
    if (boardScale(now, w, h, 0) > boardScale(kept, w, h, 0)) kept = now;
  }
  return kept;
}

/** The width of a row at `scale`: note, formula and the words after it, with small gaps. */
export function rowWidth(r: BoardRow, scale: number) {
  return (r.noteW + (r.tex?.w ?? 0) + r.afterW + (r.note && r.tex ? 0.15 : 0) + (r.after && r.tex ? 0.1 : 0)) * scale;
}
