import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import opentype, { type Font } from "opentype.js";

let font: Font | undefined;

function measuredWidth(text: string, size: number) {
  if (!font) {
    const bytes = readFileSync(join(process.cwd(), "assets/fonts/DejaVuSans.ttf"));
    font = opentype.parse(Uint8Array.from(bytes).buffer);
  }
  let units = 0;
  for (const character of text.normalize("NFC")) units += font.charToGlyph(character).advanceWidth ?? font.unitsPerEm;
  return units * size / font.unitsPerEm;
}

function wrapWords(value: string, fits: (line: string) => boolean) {
  const lines: string[] = [];
  for (const paragraph of value.trim().split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/u)) {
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

/** Width and height are inches; PowerPoint font sizes are in points. Reserve
 * space for bold and for font substitutions made by the PDF renderer. */
export function fitSlideText(value: string, width: number, height: number, preferred: number, bold = false) {
  if (!value.trim()) return { lines: [], fontSize: preferred, lineHeight: 0 };
  const maxWidth = width * 72 * (bold ? 0.84 : 0.90);
  const minimum = Math.min(preferred, preferred <= 14 ? 6 : 10);
  let firstFit: { lines: string[]; fontSize: number; lineHeight: number } | null = null;
  for (let fontSize = preferred; fontSize >= minimum; fontSize--) {
    if (firstFit && fontSize < firstFit.fontSize - 4) break;
    const lineHeight = fontSize * 1.28 / 72;
    const lines = wrapWords(value, line => measuredWidth(line, fontSize) <= maxWidth);
    if (!lines || lines.length * lineHeight > height) continue;
    const fit = { lines, fontSize, lineHeight };
    if (lines.length === 1 || lines.at(-1)?.includes(" ") || value.includes("\n")) return fit;
    firstFit ??= fit;
  }
  return firstFit;
}
