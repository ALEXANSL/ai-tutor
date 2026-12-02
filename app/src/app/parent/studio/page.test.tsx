import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const catalog = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: async () => ({ familyId: "own-family" }) }));
vi.mock("@/server/studio/catalog", () => ({ studioCatalog: catalog }));
vi.mock("@/server/studio/drafts", () => ({ listStudioFormDrafts: async () => [] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/studio", () => ({ setStudioAccessAction: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
import Page from "./page";
it("groups subjects and standalone projects and exposes editing plus restore on the catalogue card", async () => {
  const base = { revision: 2, published: true, visible: false, lessonCount: 1, spentUsd: 0.2, state: "withdrawn", format: "text", createdAt: "2026-12-02T10:00:00Z" };
  const items = [{ ...base, id: "old-project", title: "Безпека", subjectId: "subject", subjectName: "Інформатика" }, { ...base, id: "course", title: "Roblox", subjectId: null, subjectName: null }];
  catalog.mockResolvedValue({ subjects: [], page: 0, hasMore: true, items: items.map(primary => ({ key: primary.id, primary, versions: [primary] })) });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ q: "", subject: "" }) }));
  expect(catalog).toHaveBeenCalledWith("own-family", { q: "", subject: "", page: 0 });
  expect(html).toContain("Інформатика"); expect(html).toContain("Самостійні курси й уроки");
  expect(html).toContain('/parent/studio/old-project?edit=1'); expect(html).toContain("Редагувати"); expect(html).toContain("Увімкнути для дитини"); expect(html).toContain("Наступна сторінка");
});

it("shows the current child's lesson, newest draft and previous version under one title", async () => {
  const base = { revision: 2, title: "Мова турботи", subjectId: "subject", subjectName: "Українська література",
    lessonCount: 1, spentUsd: 0.2, format: "text", createdAt: "2026-12-02T10:00:00Z" };
  const live = { ...base, id: "live", state: "published", published: true, visible: true };
  const latest = { ...base, id: "latest", state: "planning", published: false, visible: false, format: "presentation" };
  const previous = { ...base, id: "older", state: "ready", published: false, visible: false };
  catalog.mockResolvedValue({ subjects: [], page: 0, hasMore: false, items: [{ key: "topic", primary: live, versions: [latest, previous, live] }] });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  expect(html.match(/Мова турботи/g)).toHaveLength(1);
  for (const text of ["Доступна дитині", "Найновіша", "Інші версії", "Озвучена презентація", "/parent/studio/live", "/parent/studio/latest", "/parent/studio/older"]) expect(html).toContain(text);
});
