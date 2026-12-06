import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/auto-prep", () => ({ decideAutoPrepAction: vi.fn(), setAutoPrepLimitAction: vi.fn(), setAutoPrepSubjectsAction: vi.fn() }));
import { AutoPrepPanel } from "./AutoPrepPanel";

const view = { monthlyUsd: 300, spent: 12.5, reserved: 4, estimateUsd: 4, recent: [], subjects: [{ id: "m", name: "Математика", on: true }, { id: "g", name: "Німецька мова", on: false }],
  proposals: [{ key: "m:дроби", date: "2026-12-08", subject: "Математика", topic: "Дроби", homework: 1 }, { key: "h:греція", date: "2026-12-09", subject: "Історія", topic: "Стародавня Греція", homework: 0 }] };

it("lists the proposed topics, all picked, with the total cost and nothing started without a click", () => {
  const html = renderToStaticMarkup(<AutoPrepPanel view={view} />);
  expect(html).toContain("Дроби"); expect(html).toContain("Стародавня Греція"); expect(html).toContain("є ДЗ");
  expect(html).toContain("Підготувати вибрані: 2 (≈ $8)");
  expect(html).toContain("Без вашого підтвердження нічого не створюється");
  expect(html).toContain("Залишок ≈ $284");
});

it("says when there is nothing new to approve", () => {
  expect(renderToStaticMarkup(<AutoPrepPanel view={{ ...view, proposals: [] }} />)).toContain("Нових тем немає");
});
