import { listDays, readCell, valueProblem, videoIdSchema, type Cell, type ImportProblem, type Metric, type Period } from "../contracts";
import { findColumn, isMetric, isTotal, plain, readDay, readLength, readNumber, type Column } from "./columns";
import { parseCsv } from "./csv";

/** `table`: a total and one row per video. `chart`: days of the videos picked in Studio. `days`: days of the whole channel. */
export type Role = "table" | "chart" | "days";
/** Where the file is unclear. `detail` is a header or a cell of the parent's own file. */
export type Problem = ImportProblem;
export type ProblemCode = Problem["code"];
export interface StudioText { name: string; text: string }
export interface VideoAbout { title?: string; publishedAt?: string; durationSeconds?: number }
interface Row { cells: Cell[] }
export interface StudioFile { name: string; role: Role; metrics: Metric[]; unknownColumns: string[]; rows: number }
export interface StudioExport {
  files: StudioFile[];
  total: { metrics: Metric[]; cells: Cell[] } | null;
  videos: { metrics: Metric[]; rows: (Row & { videoId: string })[] } | null;
  chart: { metrics: Metric[]; rows: (Row & { videoId: string; date: string })[] } | null;
  days: { metrics: Metric[]; rows: (Row & { date: string })[] } | null;
  about: Map<string, VideoAbout>;
}
export type Parsed = { ok: true; value: StudioExport } | { ok: false; problems: Problem[] };

export const MAX_ROWS = 200_000;
const MAX_PROBLEMS = 20;
const short = (text: string) => plain(text).slice(0, 80);

export function parseStudio(texts: StudioText[]): Parsed {
  const out: StudioExport = { files: [], total: null, videos: null, chart: null, days: null, about: new Map() };
  const problems: Problem[] = [];
  let left = MAX_ROWS;
  for (const { name, text } of texts) {
    const bad = (code: ProblemCode, line?: number, detail?: string) => { problems.push({ file: name, code, ...(line ? { line } : {}), ...(detail ? { detail: short(detail) } : {}) }); };
    const csv = parseCsv(text.replace(/^\uFEFF/, ""));
    if (!csv.ok) { bad("bad_text", csv.line); continue; }
    const [head, ...rows] = csv.rows;
    if (!head || !rows.length) { bad("empty"); continue; }
    left -= rows.length;
    if (left < 0) { bad("too_many_rows"); break; }

    const found = head.cells.map(findColumn), at = (column: Column) => found.findIndex(f => f?.column === column);
    const content = at("content"), date = at("date");
    if (content < 0 && date < 0) { bad("unknown_file", head.line, head.cells.join(", ")); continue; }
    const twice = found.find((f, i) => f && at(f.column) !== i);
    if (twice) { bad("same_column", head.line, head.cells[at(twice.column)]); continue; }
    const role: Role = date < 0 ? "table" : content < 0 ? "days" : "chart";
    if (out.files.some(f => f.role === role)) { bad("same_role"); continue; }
    const metrics = found.flatMap((f, i) => (f && isMetric(f.column) ? [{ metric: f.column, i }] : []));
    if (!metrics.length) { bad("no_numbers", head.line, head.cells.join(", ")); continue; }
    // Only one language decides how a decimal comma is read.
    const language = found.some(f => f?.language === "uk") ? "uk" : "en";
    const names = metrics.map(m => m.metric);
    out.files.push({ name, role, metrics: names, unknownColumns: head.cells.filter((_, i) => !found[i]).map(short), rows: rows.length });

    const seen = new Set<string>();
    const videos: NonNullable<StudioExport["videos"]>["rows"] = [], chart: NonNullable<StudioExport["chart"]>["rows"] = [], days: NonNullable<StudioExport["days"]>["rows"] = [];
    for (const { line, cells: raw } of rows) {
      if (problems.length >= MAX_PROBLEMS) break;
      if (raw.length > head.cells.length) { bad("long_row", line); continue; }
      // A row that ends early keeps what it has; the rest is missing, not zero.
      const cell = (i: number) => (i < 0 ? "" : raw[i] ?? "");
      const total = role === "table" && isTotal(cell(content)), videoId = plain(cell(content)), day = date < 0 ? null : readDay(cell(date));
      if (content >= 0 && !total && !videoIdSchema.safeParse(videoId).success) { bad("bad_video", line, cell(content)); continue; }
      if (date >= 0 && !day) { bad("bad_date", line, cell(date)); continue; }
      const key = `${total ? "total" : videoId}|${day}`;
      if (seen.has(key)) { bad("same_row", line, total ? cell(content) : videoId || day!); continue; }
      seen.add(key);
      const values = metrics.map(m => readNumber(cell(m.i), language, m.metric));
      const wrong = values.findIndex((v, i) => v === undefined || (v !== null && valueProblem(names[i]!, v) !== null));
      if (wrong >= 0) { bad("bad_number", line, `${head.cells[metrics[wrong]!.i]}: ${cell(metrics[wrong]!.i)}`); continue; }
      const cells = values.map(v => readCell(v));
      if (total) out.total = { metrics: names, cells };
      else if (role === "chart") chart.push({ date: day!, videoId, cells });
      else if (role === "days") days.push({ date: day!, cells });
      else {
        videos.push({ videoId, cells });
        const title = cell(at("title")).trim().slice(0, 500), publishedAt = readDay(cell(at("published"))), durationSeconds = readLength(cell(at("length")));
        out.about.set(videoId, { ...(title ? { title } : {}), ...(publishedAt ? { publishedAt } : {}), ...(durationSeconds === null ? {} : { durationSeconds }) });
      }
    }
    if (role === "chart") out.chart = { metrics: names, rows: chart };
    else if (role === "days") out.days = { metrics: names, rows: days.sort((a, b) => a.date.localeCompare(b.date)) };
    else if (videos.length) out.videos = { metrics: names, rows: videos };
  }
  if (!problems.length && !out.files.length) problems.push({ file: "", code: "empty" });
  return problems.length ? { ok: false, problems: problems.slice(0, MAX_PROBLEMS) } : { ok: true, value: out };
}

/** The first and last measured day. Publish dates are not measured days. */
export function measuredDays(e: StudioExport): Period | null {
  const dates = [...(e.days?.rows ?? []), ...(e.chart?.rows ?? [])].map(r => r.date).sort();
  return dates.length ? { from: dates[0]!, to: dates.at(-1)! } : null;
}
/** Studio puts both dates into the name of its archive. */
export function periodFromName(names: string[]): Period | null {
  for (const name of names) {
    const m = /(\d{4}-\d{2}-\d{2})[ _–-]+(\d{4}-\d{2}-\d{2})/.exec(name);
    const from = readDay(m?.[1] ?? ""), to = readDay(m?.[2] ?? "");
    if (from && to && from <= to) return { from, to };
  }
  return null;
}
export const missingBetween = (p: Period, present: ReadonlySet<string>) => listDays(p).filter(d => !present.has(d));
