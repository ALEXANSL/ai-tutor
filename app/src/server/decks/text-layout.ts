import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import opentype, { type Font } from "opentype.js";

const fonts: Record<string, Font> = {};
const load = (file: string) => fonts[file] ??= opentype.parse(Uint8Array.from(readFileSync(join(process.cwd(), "assets/fonts", file))).buffer);

/** Width in points. D-153/D-155: both brand fonts are measured with their real metrics (Unbounded Bold
 * for titles, Nunito Bold for text), so a line that visibly fits is never shrunk. */
export function measuredWidth(text: string, size: number, display = false) {
  const font = load(display ? "Unbounded-Bold.ttf" : "Nunito-Bold.ttf");
  let units = 0;
  for (const character of text.normalize("NFC")) units += font.charToGlyph(character).advanceWidth ?? font.unitsPerEm;
  return units * size / font.unitsPerEm;
}

/** A number never parts with its unit: «−3» at the end of a line and «°C» on the next one is hard to read. */
const GAP = /\s+(?!(?:°[CС]?|%|грн|мм|см|дм|км|м|кг|г|мл|л|год|хв|с)[²³]?(?![\p{L}\p{N}]))|(?<!\d)\s+/u;
function wrapWords(value: string, fits: (line: string) => boolean) {
  const lines: string[] = [];
  for (const paragraph of value.trim().split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.trim().split(GAP)) {
      const parts = fits(word) ? [word] : word.split(/(?<=[-‐])/u).filter(Boolean);
      if (parts.some(part => !fits(part))) return null;
      parts.forEach((part, index) => {
        const combined = line ? line + (index === 0 ? " " : "") + part : part;
        if (line && !fits(combined)) {
          lines.push(line);
          line = part;
        } else line = combined;
      });
    }
    lines.push(line);
  }
  // Avoid leaving one short word dangling, when both lines can still fit.
  const last = lines.at(-1), previous = lines.at(-2);
  if (last && previous && !/[-‐]$/u.test(previous) && !last.includes(" ") && previous.split(" ").length >= 3 && !value.includes("\n")) {
    const word = previous.slice(previous.lastIndexOf(" ") + 1);
    if (fits(`${word} ${last}`)) {
      lines[lines.length - 2] = previous.slice(0, -word.length - 1);
      lines[lines.length - 1] = `${word} ${last}`;
    }
  }
  return lines;
}

/** Width and height are inches; PowerPoint font sizes are in points. A little room is kept for
 * renderer differences. D-155 (Alex 2026-12-04): the text keeps the size it is given whenever it
 * fits; a short last line is fixed by moving words, never by shrinking the font. Only text that
 * really does not fit gets the largest smaller size that does. */
export function fitSlideText(value: string, width: number, height: number, preferred: number, _bold = false, display = false) {
  if (!value.trim()) return { lines: [], fontSize: preferred, lineHeight: 0 };
  const maxWidth = width * 72 * (display ? 0.94 : 0.93);
  const minimum = Math.min(preferred, preferred <= 14 ? 6 : 10);
  for (let fontSize = preferred; fontSize >= minimum; fontSize--) {
    const lineHeight = fontSize * (display ? 1.22 : 1.28) / 72;
    const lines = wrapWords(value, line => measuredWidth(line, fontSize, display) <= maxWidth);
    if (lines && lines.length * lineHeight <= height) return { lines, fontSize, lineHeight };
  }
  return null;
}
