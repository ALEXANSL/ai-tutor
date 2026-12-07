import { describe, expect, it } from "vitest";
import { homeworkSummary } from "./homework-summary";
import type { SchoolEntryView } from "./eschool";

const row = (id: string, dueDate: string | null, extra: Partial<{ status: string; kind: string; cancelled: boolean; workHref: string | null; lessonDate: string }> = {}) => ({
  id,
  entry: {
    status: extra.status ?? "todo", workHref: extra.workHref ?? null, lessonHref: null,
    source: { kind: extra.kind ?? "homework", dueDate, lessonDate: extra.lessonDate ?? "2026-11-24", subject: "Математика", text: `Задача ${id}`, topic: "", cancelled: extra.cancelled ?? false },
  },
}) as unknown as SchoolEntryView;

describe("homeworkSummary (D-132, D-166)", () => {
  const today = "2026-11-25";
  it("counts overdue but lists only today and the nearest dates, today first", () => {
    const s = homeworkSummary([row("a", "2026-11-28"), row("b", "2026-11-25", { workHref: "/homework?work=1" }), row("c", "2026-11-20"), row("d", null), row("e", null, { lessonDate: today }), row("f", "2026-12-02")], today);
    expect(s).toMatchObject({ overdue: 2, today: 2, soon: 2 });
    expect(s.open.map((i) => i.id)).toEqual(["b", "e", "a"]);
    expect(s.open[0]).toMatchObject({ href: "/homework?work=1", due: "На сьогодні" });
    expect(s.open[2]).toMatchObject({ href: "/school", due: "Незабаром" });
  });
  it("ignores done, cancelled and non-homework entries", () => {
    const s = homeworkSummary([row("a", today, { status: "done" }), row("b", today, { cancelled: true }), row("c", today, { kind: "lesson" })], today);
    expect(s).toEqual({ overdue: 0, today: 0, soon: 0, open: [] });
  });
});
