import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/auto-prep", () => ({ setAutoPrepLimitAction: vi.fn(), setAutoPrepSubjectsAction: vi.fn() }));
vi.mock("@/app/actions/school-week", () => ({ queueSchoolWeekAction: vi.fn() }));
import { AutoPrepPanel } from "./AutoPrepPanel";
import { WeekPrep, type WeekPrepRow } from "./WeekPrep";

it("shows this month's spend against the limit and the subjects pre-ticked", () => {
  const html = renderToStaticMarkup(<AutoPrepPanel view={{ monthlyUsd: 300, spent: 12.5, reserved: 4, left: 283.5, estimateUsd: 4, subjects: [{ id: "m", name: "Математика", on: true }, { id: "g", name: "Німецька мова", on: false }] }} />);
  expect(html).toContain("цього місяця $13 (+$4 готується) з $300");
  expect(html).toContain("Математика"); expect(html).toContain("Німецька мова");
});

const row = (key: string, extra: Partial<WeekPrepRow>): WeekPrepRow => ({ key, date: "2026-12-08", lessonId: key, homework: [], subject: "Історія", topic: "Греція", time: "", existing: null, book: null, ...extra });

it("pre-ticks the suggested lessons, marks prepared ones and shows the cost before the parent presses «Підготувати»", () => {
  const html = renderToStaticMarkup(<WeekPrep days={[{ date: "2026-12-08", rows: [row("a", { suggested: true }), row("b", { prepared: true, topic: "Рим" })] }]} budget={{ left: 100, estimateUsd: 4 }} />);
  expect(html).toContain("Підготувати (1)");
  expect(html).toContain("Уже готується або готово");
  expect(html).toContain("Орієнтовно ≈ $4 за 1 урок");
});

it("a ticked lesson stays a compact card: no wish form opens on the checkbox, details are behind the card", () => {
  const html = renderToStaticMarkup(<WeekPrep days={[{ date: "2026-12-08", rows: [row("a", { suggested: true }), row("b", {})] }]} budget={{ left: 100, estimateUsd: 4 }} />);
  expect(html).not.toContain("<dialog");
  expect(html).not.toContain("Побажання до цього уроку");
  expect(html).toContain("Деталі й побажання");
  expect(html).toContain("Додати в план: Історія — Греція");
});
