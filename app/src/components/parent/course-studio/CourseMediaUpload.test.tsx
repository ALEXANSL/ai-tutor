// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock("@/app/actions/studio", () => ({ courseMediaDraftAction: f.load, saveCourseMediaDraftAction: f.save }));
import { CourseMediaUpload, type CourseMediaItem } from "./CourseMediaUpload";

const id = "11111111-1111-4111-8111-111111111111";
const path = `course-media/${"22222222-2222-4222-8222-222222222222"}/${"33333333-3333-4333-8333-333333333333"}.jpg`;
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  f.load.mockResolvedValue({ status: "ok", media: [{ path, caption: "Тимчасовий чат" }], previews: { [path]: "https://storage.example/signed.jpg" } });
  f.save.mockResolvedValue({ status: "ok" });
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function Host() {
  const [items, setItems] = useState<CourseMediaItem[]>([]);
  return <CourseMediaUpload items={items} onChange={setItems} draftOf={id} />;
}

it("D-218: loads saved screenshots with thumbnails and saves a caption change without any other button", async () => {
  await act(async () => { root.render(<Host />); });
  const img = container.querySelector("img")!;
  expect(img.getAttribute("src")).toBe("https://storage.example/signed.jpg");
  expect(img.closest("button")!.getAttribute("aria-label")).toBe("Відкрити скріншот 1 в переглядачі");
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Що на скріншоті 1"]')!;
  expect(input.value).toBe("Тимчасовий чат");

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(input, "Тимчасовий чат не зберігається в історії"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(f.save).not.toHaveBeenCalled();
  await act(async () => { vi.advanceTimersByTime(800); });
  expect(f.save).toHaveBeenCalledWith(id, [{ path, caption: "Тимчасовий чат не зберігається в історії" }]);
  expect(container.textContent).toContain("Збережено");

  await act(async () => { [...container.querySelectorAll("button")].find(b => b.textContent === "Прибрати")!.click(); });
  await act(async () => { vi.advanceTimersByTime(10); });
  expect(f.save).toHaveBeenLastCalledWith(id, []);
});

const path2 = `course-media/${"22222222-2222-4222-8222-222222222222"}/${"44444444-4444-4444-8444-444444444444"}.png`;
const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent?.includes(text) || b.getAttribute("aria-label")?.includes(text))!;
const key = (k: string) => act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: k })); });

it("D-219: screenshots open in an in-page viewer with back/next, keyboard, accept and two-step delete", async () => {
  f.load.mockResolvedValue({ status: "ok", media: [{ path, caption: "Тимчасовий чат" }, { path: path2, caption: "Меню плюс" }], previews: { [path]: "https://s/1.jpg", [path2]: "https://s/2.png" } });
  await act(async () => { root.render(<Host />); });
  expect(container.querySelector("a")).toBeNull();
  await act(async () => { button("Переглянути всі").click(); });
  const dialog = () => document.querySelector('[role="dialog"]');
  expect(dialog()!.textContent).toContain("Скріншот 1 з 2");
  await key("ArrowRight");
  expect(dialog()!.textContent).toContain("Скріншот 2 з 2");
  await key("ArrowRight");
  expect(dialog()!.textContent).toContain("Скріншот 1 з 2");
  await act(async () => { button("Попередній").click(); });
  expect(dialog()!.textContent).toContain("Скріншот 2 з 2");
  await act(async () => { button("Наступний").click(); });

  await act(async () => { button("✓ Прийняти").click(); });
  await act(async () => { vi.advanceTimersByTime(10); });
  expect(f.save).toHaveBeenLastCalledWith(id, [{ path, caption: "Тимчасовий чат", reviewed: true }, { path: path2, caption: "Меню плюс" }]);
  expect(dialog()!.textContent).toContain("Скріншот 2 з 2");
  expect(dialog()!.textContent).toContain("Прийнято 1 з 2");

  await act(async () => { button("Видалити").click(); });
  expect(f.save).toHaveBeenCalledTimes(1);
  await act(async () => { button("Так, видалити").click(); });
  await act(async () => { vi.advanceTimersByTime(10); });
  expect(f.save).toHaveBeenLastCalledWith(id, [{ path, caption: "Тимчасовий чат", reviewed: true }]);
  expect(dialog()!.textContent).toContain("Скріншот 1 з 1");
  await key("Escape");
  expect(dialog()).toBeNull();
  expect(container.textContent).toContain("Прийнято 1 з 1");
});
