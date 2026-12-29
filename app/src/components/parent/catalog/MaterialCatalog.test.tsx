// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { parseCatalogFilters, type CatalogItem } from "@/lib/catalog";
import { MaterialCatalog } from "./MaterialCatalog";

vi.mock("@/app/actions/catalog", () => ({ setCatalogArchivedAction: vi.fn() }));
vi.mock("@/components/brand/AutoCover", () => ({ AutoCover: () => null }));
const item: CatalogItem = {
  key: "lesson:1", kind: "lesson", lessonLevel: "extended", title: "Дроби",
  subjectId: "s1", subjectName: "Математика", topicTitle: null, grade: 6,
  createdAt: "2026-12-25T10:00:00Z", status: "child", href: "/parent/subjects/s1",
  cover: null, notes: [], archived: false,
};

it("restores the real browser URL on a cached return and follows subsequent history changes", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const old = window.location.href;
  const box = document.createElement("div"), root = createRoot(box);
  const empty = parseCatalogFilters(new URLSearchParams());
  const render = () => root.render(<MaterialCatalog items={[item]} initialFilters={empty} timeZone="Europe/Kyiv" />);
  try {
    window.history.replaceState(null, "", "/parent/catalog?level=extended&subject=s1");
    act(render);
    expect(box.querySelector('a[href="/parent/subjects/s1"]')).toBeTruthy();
    expect(window.location.search).toBe("?level=extended&subject=s1");
    act(() => {
      window.history.replaceState(null, "", "/parent/catalog");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(box.querySelector('a[href="/parent/subjects/s1"]')).toBeNull();
    act(() => [...box.querySelectorAll("button")].find(b => b.textContent?.includes("Математика"))!.click());
    expect(window.location.search).toBe("?subject=s1");
    expect(box.querySelector('a[href="/parent/subjects/s1"]')).toBeTruthy();
    act(() => {
      window.history.replaceState(null, "", "/parent/catalog?q=%D0%B4%D1%80%D0%BE%D0%B1%D0%B8&subject=s1");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(box.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("дроби");
  } finally {
    act(() => root.unmount());
    window.history.replaceState(null, "", old);
    vi.unstubAllGlobals();
  }
});
