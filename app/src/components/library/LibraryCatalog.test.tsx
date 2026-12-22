// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { bookFixture } from "@/server/audiobooks/__fixtures__/part";
import { LibraryCatalog } from "./LibraryCatalog";

it("opens a shelf without typing, preserves destinations and keeps filenames parent-only", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const box = document.createElement("div"), root = createRoot(box);
  const books = [{ ...bookFixture, shelf: "book" as const, originalName: "private_filename.epub" }];
  const decks = [{ id: "deck", title: "Світ океану", subject: "Географія" }];
  try {
    act(() => root.render(<LibraryCatalog books={books} decks={decks} parent={false} />));
    expect(box.textContent).not.toContain("private_filename");
    expect(box.querySelector('a[href="/presentations/deck"]')).toBeTruthy();
    const shelf = [...box.querySelectorAll("button")].find(el => el.textContent?.includes("Презентації"))!;
    act(() => shelf.click());
    expect(box.textContent).not.toContain(bookFixture.title);
    act(() => shelf.click());
    expect(box.textContent).toContain(bookFixture.title);
    act(() => root.render(<LibraryCatalog books={books} parent />));
    expect(box.textContent).toContain("private_filename.epub");
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});

it("loads only nearby tiles and keeps a clickable illustrated fallback on failure", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const show: (() => void)[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { show.push(() => cb([{ isIntersecting: true }])); }
    observe() {}
    disconnect() {}
  });
  const box = document.createElement("div"), root = createRoot(box);
  try {
    act(() => root.render(<LibraryCatalog books={[{ ...bookFixture, shelf: "textbook" }]} parent={false}
      decks={[{ id: "lesson", title: "Тема", subject: "Історія" }]} />));
    expect(box.querySelector("img")).toBeNull();
    act(() => show[0]!());
    const cover = box.querySelector("img")!;
    expect(new URL(cover.src).pathname).toBe("/api/library/preview/book/" + bookFixture.id);
    expect(cover.closest("a")?.getAttribute("href")).toBe("/library/" + bookFixture.id);
    act(() => { cover.dispatchEvent(new Event("error")); });
    expect(box.querySelector("a [data-auto-cover]")).toBeTruthy();
    expect(box.querySelector("img")).toBeNull();
    act(() => show[1]!());
    expect(new URL(box.querySelector("img")!.src).pathname).toBe("/api/library/preview/deck/lesson");
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});
