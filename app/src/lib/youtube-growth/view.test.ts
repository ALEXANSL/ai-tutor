import { describe, expect, it } from "vitest";
import { choosePeriod, readView, toChannel, viewHref } from "./view";

const at = (q: string) => readView(new URLSearchParams(q));
describe("the address of the center", () => {
  it("survives a round trip and falls back on anything unknown", () => {
    for (const q of ["", "kind=adult&tab=videos&video=TEST0000001&span=7&format=short&sort=title&group=%D0%9C%D0%BE%D0%B2%D0%B0&lang=en", "span=own&from=2026-12-01&to=2026-12-05&metric=subscribersGained"])
      expect(viewHref(at(q))).toBe(`/parent/youtube-growth${q && `?${q}`}`);
    expect(at("kind=evil&tab=x&video=<script>&span=999&from=tomorrow&format=news&lang=de")).toEqual(at(""));
    expect(at("tab=decisions&video=TEST0000001")).toMatchObject({ tab: "decisions", video: "TEST0000001" });
    expect(at("kind=both&tab=videos&video=TEST0000001")).toMatchObject({ tab: "overview", video: "" });
  });
  it("carries only dates and the metric to another channel (Q08)", () => {
    const next = toChannel(at("tab=videos&video=TEST0000001&span=7&format=short&sort=title&group=x&lang=en&metric=minutesWatched"), "adult");
    expect(viewHref(next)).toBe("/parent/youtube-growth?kind=adult&tab=videos&span=7&metric=minutesWatched");
    expect(toChannel(at("tab=sources"), "both").tab).toBe("overview");
  });
  it("explains a wrong period instead of guessing (Q09)", () => {
    const own = (from: string, to: string) => choosePeriod({ span: "own", from, to }, "2026-12-23");
    expect(choosePeriod({ span: "7", from: "", to: "" }, "2026-03-10")).toEqual({ ok: true, period: { from: "2026-03-02", to: "2026-03-08" } });
    expect(own("2026-09-25", "2026-12-23").ok).toBe(true);
    for (const [from, to] of [["", "2026-12-01"], ["2026-12-05", "2026-12-01"], ["2026-09-24", "2026-12-23"], ["2026-12-20", "2026-12-24"]] as const) expect(own(from, to).ok).toBe(false);
  });
});
