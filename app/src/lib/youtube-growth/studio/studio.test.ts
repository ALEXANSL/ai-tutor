import { describe, expect, it } from "vitest";
import { completenessOf, type Channel, type Report } from "../contracts";
import { findColumn, readDay, readLength, readNumber } from "./columns";
import { parseCsv } from "./csv";
import { parseStudio, periodFromName, studioReports, type StudioExport } from "./index";

// The sample of docs/youtube-growth/acceptance.md. All ids and numbers are made up.
const TABLE = `Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Thumbnail impressions,Thumbnail click-through rate (%)
Total,,,,31,1.5,3,2000,0.80
TEST0000001,"Тема, частина 1","Dec 1, 2026",600,20,1.0,1,1200,0.50
TEST0000002,Тема 2,"Dec 2, 2026",300,10,0.5,,800,1.25
`;
const CHART = `Date,Content,Video title,Video publish time,Duration,Views\n2026-12-03,TEST0000001,"Тема, частина 1","Dec 1, 2026",600,12\n`;
const DAYS = "Date,Views\n2026-12-03,15\n2026-12-04,16\n";
const K: Channel = { kind: "kids", channelId: "UC" + "k".repeat(22) };
const NOW = new Date("2026-12-10T12:00:00Z"), period = { from: "2026-12-03", to: "2026-12-04" };

const parse = (...texts: string[]) => parseStudio(texts.map((text, i) => ({ name: `${i}.csv`, text })));
const good = (...texts: string[]): StudioExport => { const p = parse(...texts); if (!p.ok) throw new Error(JSON.stringify(p.problems)); return p.value; };
const problems = (...texts: string[]) => { const p = parse(...texts); return p.ok ? [] : p.problems.map(x => [x.code, x.line]); };
const reports = (e: StudioExport, p = period, manual = false) => studioReports(e, K, p, NOW, manual);
const of = (all: Report[] | null, profile: Report["profile"]) => all!.find(r => r.profile === profile)!;
const values = (r: Report, column = 0) => r.rows.map(row => row.cells[column]!.value);

describe("Q04: the sample export", () => {
  const all = reports(good("\uFEFF" + TABLE, CHART, DAYS));
  it("keeps every level apart", () => {
    expect(all!.map(r => r.profile)).toEqual(["studio_total", "studio_videos", "studio_chart", "studio_days"]);
    expect(values(of(all, "studio_total"))).toEqual([31]);
    expect(values(of(all, "studio_videos"))).toEqual([20, 10]);
    expect(values(of(all, "studio_chart"))).toEqual([12]);
    expect(values(of(all, "studio_days"))).toEqual([15, 16]);
    expect(all!.every(r => completenessOf(r) === "complete")).toBe(true);
  });
  it("reads CTR as percentage points and an empty cell as missing", () => {
    const total = of(all, "studio_total"), videos = of(all, "studio_videos");
    const ctr = total.columns.findIndex(c => c.metric === "impressionsCtr"), subscribers = videos.columns.findIndex(c => c.metric === "subscribersStudio");
    expect(total.columns[ctr]!.unit).toBe("percent"); expect(values(total, ctr)).toEqual([0.8]);
    expect(videos.rows[1]!.cells[subscribers]).toEqual({ quality: "missing", value: null });
  });
  it("keeps titles, publish days and lengths, and never takes a publish day for a measured one", () => {
    const e = good(TABLE);
    expect(e.about.get("TEST0000001")).toEqual({ title: "Тема, частина 1", publishedAt: "2026-12-01", durationSeconds: 600 });
    expect(of(reports(e), "studio_videos").coverage).toEqual({ ...period, missingDays: [] });
  });
});

describe("dates and gaps", () => {
  it("marks totals as partial when the last days are not there yet", () => {
    const all = reports(good(TABLE, DAYS), { from: "2026-12-03", to: "2026-12-06" });
    expect(of(all, "studio_total")).toMatchObject({ coverage: { to: "2026-12-04" }, rows: [{ cells: [{ quality: "partial", value: 31 }, {}, {}, {}, {}] }] });
    expect(of(all, "studio_days").warnings).toContain("late_data");
  });
  it("names a missing day and never fills it with a zero", () => {
    const all = reports(good("Date,Views\n2026-12-05,0\n2026-12-03,15\n"), { from: "2026-12-03", to: "2026-12-05" });
    expect(of(all, "studio_days")).toMatchObject({ coverage: { missingDays: ["2026-12-04"] }, rows: [{ date: "2026-12-03" }, { date: "2026-12-05", cells: [{ quality: "zero" }] }] });
  });
  it("does not fill the chart's empty days and knows it is a subset", () => {
    const all = reports(good(CHART), { from: "2026-12-01", to: "2026-12-07" });
    expect(all).toHaveLength(1); expect(all![0]).toMatchObject({ rowScope: "subset", rows: [{ date: "2026-12-03" }] });
  });
  it("refuses a period that leaves out measured days or has not begun", () => {
    expect(reports(good(DAYS), { from: "2026-12-04", to: "2026-12-05" })).toBeNull();
    expect(reports(good(TABLE), { from: "2026-12-20", to: "2026-12-21" })).toBeNull();
  });
  it("finds the dates in the archive's name", () => {
    expect(periodFromName(["Content 2026-12-03_2026-12-04 Channel.zip"])).toEqual(period);
    for (const name of ["Content.zip", "2026-12-04_2026-12-03.zip", "2026-02-30_2026-03-01.zip"]) expect(periodFromName([name])).toBeNull();
  });
  it("marks a list cut at Studio's limit and a channel matched by hand", () => {
    const rows = Array.from({ length: 500 }, (_, i) => `TEST${String(i).padStart(7, "0")},1`).join("\n");
    expect(of(reports(good(`Content,Views\n${rows}`), period, true), "studio_videos")).toMatchObject({ rowScope: "top", warnings: ["unknown_timezone", "manual_channel_match", "top_rows_only"] });
  });
});

describe("Ukrainian export", () => {
  it("knows the headers and the decimal comma, and only there", () => {
    const e = good(`Контент,Назва відео,Час публікації відео,Тривалість,Перегляди,Час перегляду (години)\nУсього,,,,1\u00a0234,"1,5"\nTEST0000001,Тема,1 груд. 2026 р.,0:10:00,20,"1,0"\n`);
    expect(e.total!.cells.map(c => c.value)).toEqual([1234, 1.5]);
    expect(e.about.get("TEST0000001")).toMatchObject({ publishedAt: "2026-12-01", durationSeconds: 600 });
    expect(readNumber("0,80", "uk", "impressionsCtr")).toBe(0.8);
    expect(readNumber("0,80", "en", "impressionsCtr")).toBeUndefined();
    expect(readNumber("1,234", "en", "views")).toBe(1234);
  });
  it("reads days and lengths strictly", () => {
    expect(["Dec 3, 2026", "3 грудня 2026 р.", "2026-12-03"].map(readDay)).toEqual(Array(3).fill("2026-12-03"));
    for (const bad of ["03.12.2026", "Feb 30, 2026", "Foo 3, 2026", ""]) expect(readDay(bad)).toBeNull();
    expect([readLength("1:02:03"), readLength("2:03"), readLength("2:73")]).toEqual([3723, 123, null]);
    expect(findColumn("  VIEWS ")?.column).toBe("views");
  });
});

describe("unclear files", () => {
  it("warns about a new column and keeps the rest", () => {
    const e = good("Content,Views,Hype\nTEST0000001,5,9\n");
    expect(e.files[0]).toMatchObject({ role: "table", unknownColumns: ["Hype"] });
    expect(of(reports(e), "studio_videos").warnings).toContain("unknown_columns");
  });
  it("keeps a row that ends early", () => expect(good("Content,Views,Subscribers\nTEST0000001,5\n").videos!.rows[0]!.cells).toEqual([{ quality: "available", value: 5 }, { quality: "missing", value: null }]));
  it("keeps a formula as text (Q07)", () => expect(good('Content,Video title,Views\nTEST0000001,"=HYPERLINK(""http://x"")",5\n').about.get("TEST0000001")!.title).toBe('=HYPERLINK("http://x")'));
  it("says where and why it refuses", () => {
    expect(problems("Title,Views\na,1\n")).toEqual([["unknown_file", 1]]);
    expect(problems("Content,Video title\nTEST0000001,a\n")).toEqual([["no_numbers", 1]]);
    expect(problems("Content,Views,Views\nTEST0000001,1,2\n")).toEqual([["same_column", 1]]);
    expect(problems("Content,Views\nTEST0000001,1\nTEST0000001,1\nTotal,2\nTotal,3\n")).toEqual([["same_row", 3], ["same_row", 5]]);
    expect(problems("Content,Views\nTEST0000001,1,2\nplaylist,1\nTEST0000002,-1\nTEST0000003,abc\nTEST0000004,1.5\n")).toEqual([["long_row", 2], ["bad_video", 3], ["bad_number", 4], ["bad_number", 5], ["bad_number", 6]]);
    expect(problems("Date,Views\n2026-02-30,1\n")).toEqual([["bad_date", 2]]);
    expect(problems(DAYS, DAYS)).toEqual([["same_role", undefined]]);
    expect(problems("Date,Views\n")).toEqual([["empty", undefined]]);
    expect(problems('Content,Views\n"TEST0000001,1\n')).toEqual([["bad_text", 2]]);
    expect(problems()).toEqual([["empty", undefined]]);
  });
  it("counts lines through a quoted line break", () => {
    expect(parseCsv('a,"b\nc"\r\nd,"e""f"')).toEqual({ ok: true, rows: [{ line: 1, cells: ["a", "b\nc"] }, { line: 3, cells: ["d", 'e"f'] }] });
    for (const bad of ['a"b,c', '"a"b,c', '"a']) expect(parseCsv(bad).ok).toBe(false);
  });
});
