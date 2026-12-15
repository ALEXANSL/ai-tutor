import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/auto-prep", () => ({ setAutoPrepLimitAction: vi.fn(), setAutoPrepSubjectsAction: vi.fn() }));
vi.mock("@/app/actions/school-week", () => ({ queueSchoolWeekAction: vi.fn() }));
import { AutoPrepPanel } from "./AutoPrepPanel";
import { WeekPrep, type WeekPrepRow } from "./WeekPrep";

it("shows this month's spend against the limit and the subjects pre-ticked", () => {
  const html = renderToStaticMarkup(<AutoPrepPanel view={{ monthlyUsd: 300, spent: 12.5, reserved: 4, left: 283.5, estimateUsd: 4, subjects: [{ id: "m", name: "Математика", on: true }, { id: "g", name: "Німецька мова", on: false }] }} />);
  expect(html).toContain("ліміт $300 на місяць (витрачено $13, ще $4 готується)");
  expect(html).toContain("Математика"); expect(html).toContain("Німецька мова");
});

const row = (key: string, extra: Partial<WeekPrepRow>): WeekPrepRow => ({ key, date: "2026-12-08", lessonId: key, homework: [], subject: "Історія", subjectKey: "history", started: null, topic: "Греція", time: "", existing: null, book: null, ...extra });

it("D-194: ticks nothing on open, offers the main subjects as one button and marks prepared topics", () => {
  const html = renderToStaticMarkup(<WeekPrep days={[{ date: "2026-12-08", rows: [row("a", { suggested: true }), row("b", { prepared: true, topic: "Рим" })] }]} budget={{ left: 100, estimateUsd: 4 }} />);
  expect(html).not.toContain("Підготувати (");
  expect(html).not.toContain("checked");
  expect(html).toContain("Вибрати основні предмети (1)");
  expect(html).toContain("Уже готується або готово");
  expect(html).toContain("Уже підготовлено або готується: 1");
});

it("a ticked lesson stays a compact card: no wish form opens on the checkbox, details are behind the card", () => {
  const html = renderToStaticMarkup(<WeekPrep days={[{ date: "2026-12-08", rows: [row("a", { suggested: true }), row("b", {})] }]} budget={{ left: 100, estimateUsd: 4 }} />);
  expect(html).not.toContain("<dialog");
  expect(html).not.toContain("Побажання до цього уроку");
  expect(html).toContain("Деталі: Історія — Греція");
  expect(html).toContain("Додати в план: Історія — Греція");
});

it("D-189: picks a whole subject, only lessons with a teacher's topic, and links a started lesson back to its day", () => {
  const html = renderToStaticMarkup(<WeekPrep monday="2026-12-07" days={[{ date: "2026-12-11", rows: [
    row("a", {}), row("b", { topic: "", subject: "Математика", subjectKey: "math" }),
    row("c", { prepared: true, started: { href: "/parent/studio/11111111-1111-4111-8111-111111111111", label: "Готуємо уроки", done: false, stuck: false } }),
  ] }]} budget={{ left: 100, estimateUsd: 4 }} />);
  expect(html).toContain("Вибрати цілий предмет");
  expect(html).toContain("Історія · 2");
  expect(html).toContain("Математика · 1");
  expect(html).toContain("Лише уроки з темою від учителя (1)");
  expect(html).toContain('id="day-2026-12-11"');
  expect(html).toContain(`href="/parent/studio/11111111-1111-4111-8111-111111111111?from=${encodeURIComponent("/parent/studio?tab=week&week=2026-12-07#day-2026-12-08")}"`);
  expect(html).toContain("Тему в щоденнику ще не вказано");
});
