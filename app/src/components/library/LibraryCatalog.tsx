"use client";
import { LibraryPreview } from "./LibraryPreview";
import Link from "next/link";
import { useState } from "react";
import type { LibraryBook } from "@/lib/audiobooks";
import { shelves, type LibraryDeck, type Shelf } from "@/lib/library-shelves";

const tile = "group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-sm hover:border-primary hover:shadow-md focus-visible:outline-4 focus-visible:outline-primary motion-safe:transition-all motion-safe:hover:-translate-y-1";

export function LibraryCatalog({ books, parent, query = "", decks = [] }: {
  books: LibraryBook[]; parent: boolean; query?: string; decks?: LibraryDeck[];
}) {
  const [active, setActive] = useState<Shelf | null>(null);
  const groups = (Object.keys(shelves) as Shelf[]).map(key => {
    const items = books.filter(book => (book.shelf ?? "file") === key);
    return { key, ...shelves[key], items, count: items.length + (key === "presentation" ? decks.length : 0) };
  }).filter(group => group.count);
  const selected = groups.some(g => g.key === active) ? active : null;
  return <>
    {parent && <form className="mb-5 flex flex-wrap gap-2">
      <label className="sr-only" htmlFor="library-search">Пошук у бібліотеці</label>
      <input id="library-search" name="q" defaultValue={query} type="search" maxLength={120} placeholder="Назва, автор, предмет або файл" className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-4" />
      <button className="min-h-12 rounded-xl bg-primary px-5 font-bold text-white">Знайти</button>
    </form>}
    {groups.length > 0 && <div role="group" aria-label="Полиці бібліотеки" className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
      {groups.map(g => <button key={g.key} type="button" aria-pressed={selected === g.key}
        onClick={() => setActive(selected === g.key ? null : g.key)}
        className={`rounded-2xl p-4 text-left font-extrabold motion-safe:transition-transform motion-safe:hover:-translate-y-1 ${g.color} ${selected === g.key ? "ring-2 ring-primary ring-offset-2" : ""}`}>
        <span className="mb-2 flex items-center justify-between"><span aria-hidden="true" className="text-3xl">{g.icon}</span><span className="rounded-full bg-white/70 px-3 py-1">{g.count}</span></span>
        {g.label}
      </button>)}
    </div>}
    {selected && <button type="button" className="mb-3 min-h-11 font-bold text-primary" onClick={() => setActive(null)}>← Усі полиці</button>}
    {groups.filter(g => !selected || g.key === selected).map(g => <section key={g.key} className="mb-7">
      <h2 className="mb-3 text-xl font-extrabold">{g.label}</h2>
      <div className={g.key === "presentation" ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3" : "grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-5 lg:grid-cols-4"}>
        {g.key === "presentation" && decks.map(deck => <Link key={"deck:" + deck.id} href={`/presentations/${deck.id}`} className={tile}>
          <LibraryPreview wide subject={deck.subject} src={`/api/library/preview/deck/${deck.id}`} />
          <div className="p-4">
            <p className="text-sm font-bold text-muted">{deck.subject}</p>
            <h3 className="mt-1 break-words text-lg font-extrabold leading-snug">{deck.title}</h3>
          </div>
        </Link>)}
        {g.items.map(book => <Link key={"book:" + book.id} href={`${parent ? "/parent/library/books" : "/library"}/${book.id}`} className={tile}>
          <LibraryPreview wide={g.key === "presentation"} subject={book.subject} src={`/api/library/preview/book/${book.id}`} />
          <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
            <h3 className="break-words font-extrabold leading-snug sm:text-lg">{book.title}</h3>
            {book.author && <p className="break-words text-sm text-muted">{book.author}</p>}
            {parent && book.originalName && <p className="break-all text-xs text-p-muted">Файл · {book.originalName}</p>}
            <p className="mt-auto pt-1 text-xs font-bold text-muted">{[book.subject && !book.title.includes(book.subject) && book.subject, book.grade && !book.title.includes(book.grade + " клас") && book.grade + " клас", book.format === "manual" ? (g.key === "presentation" ? "Презентація" : "Матеріал") : book.format.toUpperCase(), book.pages && book.format === "pdf" && book.pages + " стор."].filter(Boolean).join(" · ")}</p>
            {parent && <span className="text-sm font-bold text-primary">Назва, полиця й аудіо →</span>}
          </div>
        </Link>)}
      </div>
    </section>)}
    {!groups.length && <p className="rounded-2xl border border-line p-6 text-muted">Матеріалів не знайдено.</p>}
  </>;
}
