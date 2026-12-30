import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const catalog = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: async () => ({ familyId: "own-family" }) }));
vi.mock("@/server/studio/catalog", () => ({ studioCatalog: catalog }));
vi.mock("@/server/studio/drafts", () => ({ listStudioFormDrafts: async () => [] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
vi.mock("@/server/studio/dashboard", () => ({ readStudioDashboard: async () => ({
  working: [{ id: "w1", kind: "presentation", title: "Дроби", subject: "Математика", href: "/parent/studio/presentations/w1", status: "Готуємо презентацію", updatedAt: "2026-12-12T10:00:00Z",
    progress: { steps: ["План уроку", "Сценарій", "Дизайн і рецензія"], active: 1, detail: "Пишемо сценарій", count: { done: 4, total: 16, label: "Слайдів зі збереженим сценарієм" } } }],
  ready: [{ id: "r1", kind: "lesson", title: "Греція", subject: "Історія", href: "/parent/studio/r1", status: "Готово: переглянь і опублікуй", updatedAt: "2026-12-12T09:00:00Z" }],
  attention: [], leftovers: [], paused: [], published: 7, onYouTube: 2 }) }));
vi.mock("@/server/studio/prep-queue", () => ({ listPrepQueues: async () => [] }));
vi.mock("@/server/studio/auto-prep", () => ({ prepOverview: async () => ({ monthlyUsd: 300, spent: 40, reserved: 8, left: 252, estimateUsd: 4, subjects: [] }), preparedProjects: async () => new Map() }));
vi.mock("@/app/actions/studio", () => ({ setStudioAccessAction: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
import Page from "./page";
it("groups subjects and standalone projects and exposes editing plus restore on the catalogue card", async () => {
  const base = { revision: 2, published: true, visible: false, lessonCount: 1, spentUsd: 0.2, state: "withdrawn", format: "text", createdAt: "2026-12-02T10:00:00Z" };
  const items = [{ ...base, id: "old-project", title: "Безпека", subjectId: "subject", subjectName: "Інформатика" }, { ...base, id: "course", title: "Roblox", subjectId: null, subjectName: null }];
  catalog.mockResolvedValue({ subjects: [], page: 0, hasMore: true, items: items.map(primary => ({ key: primary.id, primary, versions: [primary] })) });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ tab: "catalog", q: "", subject: "" }) }));
  expect(catalog).toHaveBeenCalledWith("own-family", { q: "", subject: "", page: 0 });
  expect(html).toContain("Інформатика"); expect(html).toContain("Окремі уроки й курси");
  expect(html).toContain('/parent/studio/old-project?edit=1&amp;from='); expect(html).toContain("Редагувати"); expect(html).toContain("Увімкнути для дитини"); expect(html).toContain("Наступна сторінка");
});

it("shows the current child's lesson, newest draft and previous version under one title", async () => {
  const base = { revision: 2, title: "Мова турботи", subjectId: "subject", subjectName: "Українська література",
    lessonCount: 1, spentUsd: 0.2, format: "text", createdAt: "2026-12-02T10:00:00Z" };
  const live = { ...base, id: "live", state: "published", published: true, visible: true };
  const latest = { ...base, id: "latest", state: "planning", published: false, visible: false, format: "presentation" };
  const previous = { ...base, id: "older", state: "ready", published: false, visible: false };
  catalog.mockResolvedValue({ subjects: [], page: 0, hasMore: false, items: [{ key: "topic", primary: live, versions: [latest, previous, live] }] });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ tab: "catalog" }) }));
  expect(html.match(/Мова турботи/g)).toHaveLength(1);
  for (const text of ["Доступна дитині", "Найновіша", "Інші версії", "Озвучена презентація", "/parent/studio/live", "/parent/studio/latest", "/parent/studio/older"]) expect(html).toContain(text);
});

it("D-189: opens on the overview with progress, ready lessons and the monthly limit", async () => {
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  for (const text of ["Огляд", "Готуються зараз", "?section=working", "?section=ready", "Уже бачить дитина", "Ліміт підготовки цього місяця: $40 (+$8 готується) з $300"]) expect(html).toContain(text);
  expect(html).not.toContain("Дроби");
  expect(html).not.toContain("Греція");
  const section = async (section: string) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ section }) }));
  const working = await section("working");
  for (const text of ["Дроби", "Крок 2 з 3: Сценарій", "Слайдів зі збереженим сценарієм: 4 з 16"]) expect(working).toContain(text);
  const ready = await section("ready");
  expect(ready).toContain("Греція");
  expect(ready).toContain(`/parent/studio/r1?from=${encodeURIComponent("/parent/studio?section=ready&page=1")}`);
  expect(html).not.toContain("Школа на завтра");
});

it("D-189: the old «Школа на завтра» link opens the week plan at that day", async () => {
  await expect(Page({ searchParams: Promise.resolve({ tab: "school", date: "2026-12-11" }) })).rejects.toThrow("redirect:/parent/studio?tab=week&week=2026-12-07#day-2026-12-11");
});
