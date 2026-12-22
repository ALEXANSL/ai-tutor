// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { hubHomework, hubView, readHubProgress, saveHubProgress } from "./lesson-hub";
import { schoolPacketFixture } from "@/server/eschool/__fixtures__/packet";
import type { SchoolEntryView } from "./eschool";

beforeEach(() => localStorage.clear());

it("accepts only known views", () => {
  expect(hubView("chat")).toBe("chat");
  expect(hubView("admin")).toBeNull();
  expect(hubView(null)).toBeNull();
});

it("remembers the slide and mission on this device and fits them to a shorter lesson", () => {
  expect(readHubProgress("a", 10)).toEqual({ slide: 0, seen: 0 });
  saveHubProgress("a", { slide: 8, seen: 9, mission: { right: 2, total: 3 } });
  expect(readHubProgress("a", 10)).toEqual({ slide: 8, seen: 9, mission: { right: 2, total: 3 } });
  expect(readHubProgress("a", 4)).toEqual({ slide: 3, seen: 4, mission: { right: 2, total: 3 } });
  localStorage.setItem("lesson-hub:a", "{broken");
  expect(readHubProgress("a", 4)).toEqual({ slide: 0, seen: 0 });
});

it("offers only this subject's current homework, nearest first, and opens existing work", () => {
  const source = schoolPacketFixture().entries[1]!;
  const view = (id: string, dueDate: string, subjectId: string, workHref: string | null = null) => ({
    id, entry: { status: "todo", subjectId, workHref, source: { ...source, dueDate, date: dueDate, text: ` Вправа ${id} ` } },
  }) as unknown as SchoolEntryView;
  const list = hubHomework([view("later", "2026-12-25", "math"), view("soon", "2026-12-23", "math", "/homework?id=1"), view("old", "2026-12-01", "math"), view("other", "2026-12-23", "history")], "math", "/homework?target=x", "2026-12-22");
  expect(list.map(item => [item.id, item.text, item.href])).toEqual([["soon", "Вправа soon", "/homework?id=1"], ["later", "Вправа later", "/homework?target=x&assignment=later"]]);
});

it("drops only the stale mission and ignores old unscoped progress", () => {
  const progress = { slide: 2, seen: 3, mission: { right: 1, total: 2 } };
  saveHubProgress("deck", progress);
  expect(readHubProgress("scoped", 5, "v1")).toEqual({ slide: 0, seen: 0 });
  saveHubProgress("scoped", progress, "v1");
  expect(readHubProgress("scoped", 5, "v1")).toEqual(progress);
  expect(readHubProgress("scoped", 5, "v2")).toEqual({ slide: 2, seen: 3 });
});
