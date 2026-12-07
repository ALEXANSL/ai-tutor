// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { schoolPacketFixture } from "@/server/eschool/__fixtures__/packet";
import type { SchoolEntryView, SchoolSource } from "@/lib/eschool";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/actions/eschool", () => ({ setSchoolStatusAction: vi.fn(), schoolLessonOptionsAction: vi.fn(), mapSchoolEntryAction: vi.fn(), launchSchoolHomeworkAction: vi.fn() }));
import { SchoolEntries } from "./SchoolEntries";
let root: Root, container: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
function item(id: string, changes: Partial<SchoolSource>, status: "todo" | "done" = "todo", changed = false): SchoolEntryView {
  return { id, entry: { version: 1, revision: 0, childId: "child", identity: { schoolId: 100, pupilId: 200, classLabel: "" }, source: { ...schoolPacketFixture().entries[1]!, ...changes }, capturedAt: "2026-11-11T12:00:00Z", syncedAt: "2026-11-11T12:00:00Z", status, changed, subjectId: null, topicId: null, lessonHref: null, workHref: null } };
}
const entries = [
  item("friday", { subject: "Математика", topic: "Дроби", lessonDate: "2026-11-09", dueDate: "2026-11-13" }),
  item("lesson", { kind: "lesson", subject: "Географія", topic: "Планета", lessonDate: "2026-11-11", dueDate: null }),
  item("monday", { subject: "Історія", topic: "Цивілізації", lessonDate: "2026-11-09", dueDate: null }),
  item("done", { subject: "Мистецтво", topic: "Колір", lessonDate: "2026-11-11", dueDate: null }, "done"),
  item("changed", { subject: "Українська мова", topic: "Лексика", lessonDate: "2026-11-10", dueDate: null }, "done", true),
];
function render(parent = false) { act(() => root.render(<SchoolEntries entries={entries} parent={parent} initialMode="list" />)); }
function dates(scope: ParentNode = container) { return [...scope.querySelectorAll("section[aria-label] time")].map(node => node.getAttribute("datetime")); }
const click = (label: string) => act(() => [...container.querySelectorAll("button")].find(node => node.textContent === label || node.getAttribute("aria-label") === label)!.click());
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-11T09:00:00Z")); });
afterEach(() => vi.useRealTimers());
it("lists today first, then this week, then other days latest first, without overdue or past months (parent)", () => {
  const more = [...entries,
    item("next", { subject: "Природознавство", topic: "Вода", lessonDate: "2026-11-12", dueDate: "2026-11-18" }),
    item("far", { subject: "Англійська мова", topic: "Food", lessonDate: "2026-11-12", dueDate: "2026-11-25" }),
    item("early", { subject: "Музика", topic: "Ритм", lessonDate: "2026-11-03", dueDate: "2026-11-04" }, "done"),
    item("october", { subject: "Фізкультура", topic: "Біг", lessonDate: "2026-10-01", dueDate: "2026-10-02" }, "done"),
  ];
  act(() => root.render(<SchoolEntries entries={more} parent initialMode="list" />));
  expect([...container.querySelectorAll("section[aria-label] > h2")].map(node => node.textContent?.replace(/Середа.*/, ""))).toEqual(["Сьогодні", "Цей тиждень", "Інші дні"]);
  const section = (label: string) => container.querySelector(`section[aria-label="${label}"]`)!;
  expect(section("Сьогодні").textContent).toContain("Колір");
  expect(dates(section("Цей тиждень"))).toEqual(["2026-11-10", "2026-11-13"]);
  expect(dates(section("Інші дні"))).toEqual(["2026-11-25", "2026-11-18", "2026-11-04"]);
  // Overdue (not done, past) is only in its own tab; previous months are not listed.
  expect(container.textContent).not.toContain("Цивілізації");
  expect(container.textContent).not.toContain("Біг");
  expect(container.querySelector('[role="table"]')).toBeNull();
  click("Прострочені · 1");
  expect(container.textContent).toContain("Цивілізації");
});
it("shows the child only today and coming days (status is ignored for the child)", () => {
  render(false);
  const section = (label: string) => container.querySelector(`section[aria-label="${label}"]`);
  expect(section("Сьогодні")!.textContent).toContain("Колір");
  expect(dates(section("Цей тиждень")!)).toEqual(["2026-11-13"]);
  expect(container.textContent).not.toContain("Цивілізації"); expect(container.textContent).not.toContain("Лексика");
  expect(container.textContent).not.toContain("Прострочені");
});
it("searches the homework list and says when today is free", () => {
  render(true);
  const search = container.querySelector('input[type="search"]')!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Дроби"); search.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(container.textContent).toContain("Дроби"); expect(container.textContent).not.toContain("Колір");
  expect(container.textContent).toContain("Нічого не знайдено.");
  act(() => root.unmount()); root = createRoot(container);
  act(() => root.render(<SchoolEntries entries={entries.filter(view => view.id !== "done")} initialMode="list" />));
  expect(container.textContent).toContain("На сьогодні домашніх завдань немає.");
  expect(container.textContent).not.toContain("Планета");
});
it("offers the history subject link for an old unmapped diary entry and keeps it beside a direct lesson", () => {
  const history = item("history", { subject: "Історія України. Всесвітня історія" });
  act(() => root.render(<SchoolEntries entries={[history]} subjects={[{ id: "history-subject", name: "Історія" }]} initialMode="list" />));
  expect(container.querySelector('a[href="/subject/history-subject?school=history"]')?.textContent).toBe("Відкрити предмет");
  act(() => root.render(<SchoolEntries entries={[{ ...history, entry: { ...history.entry, subjectId: "history-subject", lessonHref: "/literature-v3/lesson" } }]} subjects={[{ id: "history-subject", name: "Історія" }]} initialMode="list" />));
  expect(container.querySelector('a[href="/literature-v3/lesson"]')).toBeTruthy();
  expect(container.querySelector('a[href="/subject/history-subject?school=history"]')).toBeTruthy();
});
