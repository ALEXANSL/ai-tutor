/**
 * Alex 2026-12-18: an AI answer «Ідея | Ціна | Де шукати» stored as text lines showed on the slide as
 * grey run-on lines. The slide draws it as a real table, so the table is found here. Pure text rules.
 */
export interface TextTable { label: string; rows: string[][]; note: string }

const SPEAKER = /^(ШІ|Відповідь ШІ|AI|ChatGPT)\s*:\s*/u;

/** The table when at least two lines (header + a row) split by «|» into the same 2–6 cells; otherwise null. */
export function splitTable(text: string): TextTable | null {
  const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const first = lines.findIndex(line => line.includes("|"));
  if (first < 0) return null;
  const labelMatch = SPEAKER.exec(lines[first]!);
  const head = labelMatch ? lines[first]!.slice(labelMatch[0].length) : lines[first]!;
  const cells = (line: string) => line.replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
  const width = cells(head).length;
  if (width < 2 || width > 6) return null;
  const rows = [cells(head)];
  let n = first + 1;
  for (; n < lines.length && lines[n]!.includes("|"); n++) {
    if (/^\|?\s*:?-{2,}/u.test(lines[n]!)) continue;
    const row = cells(lines[n]!);
    if (row.length !== width) return null;
    rows.push(row);
  }
  if (rows.length < 2) return null;
  const before = lines.slice(0, first).join(" ");
  const label = [before, labelMatch?.[1] ?? ""].filter(Boolean).join(" ");
  return { label, rows, note: lines.slice(n).join(" ") };
}
