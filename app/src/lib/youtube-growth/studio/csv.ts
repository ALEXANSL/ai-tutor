export interface CsvRow { line: number; cells: string[] }
export type Csv = { ok: true; rows: CsvRow[] } | { ok: false; line: number };

/**
 * Commas, quotes and line breaks inside quotes, as Studio writes them. Anything unclear is an error with
 * its line: a guess could move numbers into the neighbouring column. A formula stays the text it is.
 */
export function parseCsv(text: string): Csv {
  const rows: CsvRow[] = [];
  let cells: string[] = [], cell = "", quoted = false, closed = false, line = 1, start = 1;
  const endCell = () => { cells.push(cell); cell = ""; closed = false; };
  const endRow = () => {
    endCell();
    if (cells.length > 1 || cells[0] !== "") rows.push({ line: start, cells });
    cells = []; start = line;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === "\n") line++;
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += c; i++; }
      else { quoted = false; closed = true; }
    } else if (c === '"') {
      if (cell !== "" || closed) return { ok: false, line };
      quoted = true;
    } else if (c === ",") endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      line++; endRow();
    } else if (closed) return { ok: false, line };
    else cell += c;
  }
  if (quoted) return { ok: false, line: start };
  if (cell !== "" || cells.length || closed) endRow();
  return { ok: true, rows };
}
