import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("@/app/actions/subject-ahead", () => ({ queueSubjectAheadAction: vi.fn() }));
import { SubjectAhead, type AheadView } from "./SubjectAhead";

const titles = ["Відсоткові розрахунки", "Коло", "Круг", "Діаграми", "Координатна пряма", "Протилежні числа", "Модуль числа"];
const view: AheadView = {
  subject: { id: "11111111-1111-4111-8111-111111111111", name: "Математика" }, book: "підручник «Математика 6»", next: 3, lastPrepared: "Круг", lastSchool: { title: "Коло", date: "2026-12-12" },
  topics: titles.map((title, index) => ({ id: `t${index}`, number: index + 1, title, href: null, school: index === 1 ? "2026-12-12" : null,
    work: index === 2 ? { href: "/parent/studio/presentations/d", label: "Уже є презентація", done: true, stuck: false } : null })),
};

it("D-194: shows where we are, offers the next topics unticked and lists earlier topics without a lesson", () => {
  const html = renderToStaticMarkup(<SubjectAhead view={view} budget={{ left: 100, estimateUsd: 4 }} />);
  expect(html).toContain("1 з 7");
  expect(html).toContain("Коло · 12 грудня");
  expect(html).toContain("Наступні теми після «Круг»");
  expect(html).toContain("Вибрати наступні 4");
  expect(html).toContain("Підготувати: Координатна пряма");
  expect(html).not.toContain("checked");
  expect(html).not.toContain("Підготувати (");
  expect(html).toContain("Раніші теми без уроку (2)");
  expect(html).toContain("Уже підготовлено (1)");
});

it("explains an empty plan", () => {
  expect(renderToStaticMarkup(<SubjectAhead view={{ ...view, topics: [], next: 0 }} />)).toContain("ще немає уроків підручника");
});
