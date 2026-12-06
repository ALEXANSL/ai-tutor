// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { ReadyLessonCatalog } from "./ReadyLessonCatalog";
import type { SubjectTopicOption } from "@/server/subjects/queries";
let root: Root, container: HTMLDivElement;
const base = { pageFrom: null, pageTo: null, literatureLessonId: null, courseLessonId: null, mathCourseV2LessonId: null, literatureV2LessonId: null, literatureV3LessonId: null, hasVideoLesson: false };
const topics: SubjectTopicOption[] = [{ ...base, id: "old", title: "Залишок індексації" }, { ...base, id: "ready", title: "§16. Цивілізації", literatureV3LessonId: "chapter" }, { ...base, id: "math", title: "§2. Дроби", mathCourseV2LessonId: "math-lesson" }];
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it("shows all supported imported formats without old indexed-only topics", () => {
  act(() => root.render(<ReadyLessonCatalog topics={topics} canOpen={true} />));
  expect(container.textContent).not.toContain("Залишок індексації"); expect(container.querySelector('a[href="/literature-v3/chapter"]')).not.toBeNull(); expect(container.querySelector('a[href="/math-course-v2/math-lesson"]')).not.toBeNull();
});
it("lets the parent search by paragraph without creating a lesson", () => {
  act(() => root.render(<ReadyLessonCatalog topics={topics} canOpen={false} />));
  const input = container.querySelector("input")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "16"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(container.querySelectorAll("li")).toHaveLength(1); expect(container.textContent).toContain("Цивілізації"); expect(container.querySelector("a")).toBeNull();
});
it("offers the script generator in the parent's own account without granting child-reader access", () => {
  act(() => root.render(<ReadyLessonCatalog topics={topics} canOpen={false} subjectId="subject" />));
  expect(container.querySelector('a[href="/parent/subjects/subject/video-script?topic=ready"]')).not.toBeNull();
  expect(container.querySelector('a[href="/literature-v3/chapter"]')).toBeNull();
});
it("offers one narrated presentation per old lesson and opens an existing one instead of paying again", () => {
  act(() => root.render(<ReadyLessonCatalog topics={topics} canOpen={false} subjectId="subject" decks={{ math: { id: "deck-1", label: "готується" } }} />));
  expect(container.querySelector('button[aria-label="Зробити презентацію з озвучкою: §16. Цивілізації"]')).not.toBeNull();
  expect(container.querySelector('button[aria-label="Зробити презентацію з озвучкою: §2. Дроби"]')).toBeNull();
  expect([...container.querySelectorAll('a[href="/parent/studio/presentations/deck-1"]')].some(link => link.textContent?.includes("готується"))).toBe(true);
});
it("keeps one main button per row and hides the rework checkboxes until asked", () => {
  act(() => root.render(<ReadyLessonCatalog topics={topics} canOpen={true} subjectId="subject" />));
  expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
  for (const row of container.querySelectorAll("li")) {
    const visible = [...row.querySelectorAll("a, button")].filter(element => !element.closest("details > div"));
    expect(visible.map(element => element.textContent)).toEqual(["Відкрити"]);
  }
  const start = [...container.querySelectorAll("button")].find(button => button.textContent === "Переробити кілька уроків")!;
  act(() => start.click());
  expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
});
