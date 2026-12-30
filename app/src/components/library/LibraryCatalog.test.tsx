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
    expect(box.querySelector("a")).toBeNull();
    const shelf = [...box.querySelectorAll("button")].find(el => el.textContent?.includes("Презентації"))!;
    act(() => shelf.click());
    expect(box.querySelector('a[href="/presentations/deck"]')).toBeTruthy();
    expect(box.textContent).not.toContain(bookFixture.title);
    act(() => shelf.click());
    expect(box.querySelector("a")).toBeNull();
    act(() => box.querySelector("button")!.click());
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
    act(() => box.querySelector("button")!.click());
    act(() => show[0]!());
    const cover = box.querySelector("img")!;
    expect(new URL(cover.src).pathname).toBe("/api/library/preview/book/" + bookFixture.id);
    expect(cover.closest("a")?.getAttribute("href")).toBe("/library/" + bookFixture.id);
    act(() => { cover.dispatchEvent(new Event("error")); });
    expect(box.querySelector("a [data-auto-cover]")).toBeTruthy();
    expect(box.querySelector("img")).toBeNull();
    act(() => [...box.querySelectorAll("button")].find(el=>el.textContent?.includes("Презентації"))!.click());
    act(() => show[1]!());
    expect(new URL(box.querySelector("img")!.src).pathname).toBe("/api/library/preview/deck/lesson");
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});

it("keeps hundreds of books folded until a subject is selected",()=>{
 vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 const box=document.createElement("div"),root=createRoot(box);
 const books=Array.from({length:300},(_,i)=>({...bookFixture,id:String(i),title:"Тема "+i,shelf:"textbook" as const,subject:i%2?"Історія":"Фізика"}));
 try {
   act(()=>root.render(<LibraryCatalog parent={false} books={books}/>));
   const pick=(name:string)=>act(()=>{[...box.querySelectorAll("button")].find(b=>b.textContent?.includes(name))!.click()});
   pick("Підручники");
   expect(box.querySelectorAll("a")).toHaveLength(0);
   pick("Фізика");
   expect(box.querySelectorAll("a")).toHaveLength(12);
   expect(box.querySelector("a")?.getAttribute("href")).toBe("/library/0");
   pick("Ще матеріали");
   expect(box.querySelectorAll("a")).toHaveLength(24);
 } finally {act(()=>root.unmount());vi.unstubAllGlobals()}
});

it("shows parent search results immediately across shelves and subjects, with one bounded page", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const box = document.createElement("div"), root = createRoot(box);
  const books = Array.from({ length: 13 }, (_, i) => ({ ...bookFixture, id: String(i), title: "Знайдено " + i,
    shelf: i % 2 ? "book" as const : "textbook" as const, subject: i % 3 ? "Історія" : "Фізика" }));
  try {
    act(() => root.render(<LibraryCatalog parent query="знайдено" books={books} />));
    expect(box.querySelector('[aria-label="Полиці бібліотеки"]')).toBeNull();
    expect(box.querySelectorAll("a")).toHaveLength(12);
    expect(box.querySelector('a[href="/parent/library/books/0"]')).toBeTruthy();
    expect(box.querySelector('a[href="/parent/library/books/1"]')).toBeTruthy();
    act(() => [...box.querySelectorAll("button")].find(b => b.textContent?.includes("Ще матеріали"))!.click());
    expect(box.querySelectorAll("a")).toHaveLength(13);
    expect(new Set([...box.querySelectorAll("a")].map(a => a.href)).size).toBe(13);
    act(() => root.render(<LibraryCatalog parent query="немає" books={[]} />));
    expect(box.textContent).toContain("Матеріалів не знайдено.");
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});
