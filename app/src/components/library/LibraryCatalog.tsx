"use client";
import Link from "next/link";
import { useState } from "react";
import type { LibraryBook } from "@/lib/audiobooks";
import { shelves, type LibraryDeck, type Shelf } from "@/lib/library-shelves";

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
      <div className="grid gap-4 md:grid-cols-2">
        {g.key === "presentation" && decks.map(deck => <Link key={deck.id} href={`/presentations/${deck.id}`} className="rounded-2xl border border-line bg-surface p-5 hover:border-primary">
          <span className="text-sm font-bold text-muted">{deck.subject}</span><h3 className="my-2 break-words text-xl font-extrabold">{deck.title}</h3>
          <span className="font-bold text-primary">▶ Відкрити урок</span>
        </Link>)}
        {g.items.map(book => <article key={book.id} className="min-w-0 rounded-2xl border border-line bg-surface p-5">
          <p className="text-sm font-bold text-muted">{[book.subject && !book.title.includes(book.subject) && book.subject, book.grade && !book.title.includes(book.grade + " клас") && book.grade + " клас", book.format === "manual" ? "Збірка" : book.format.toUpperCase(), book.pages && book.format === "pdf" && book.pages + " стор."].filter(Boolean).join(" · ")}</p>
          <h3 className="mt-2 break-words text-xl font-extrabold">{book.title}</h3>
          {book.author && <p className="mt-1 text-muted">{book.author}</p>}
          {book.chapters.length > 0 && <p className="mt-2 line-clamp-2 text-sm text-muted">{book.chapters.slice(0, 3).map(chapter => chapter.title).join(" · ")}</p>}
          {parent && book.originalName && <p className="mt-2 break-all text-xs text-p-muted">Файл · {book.originalName}</p>}
          <Link href={`${parent ? "/parent/library/books" : "/library"}/${book.id}`} className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 font-bold">
            {parent ? "Назва, полиця й аудіо →" : "Відкрити →"}
          </Link>
        </article>)}
      </div>
    </section>)}
    {!groups.length && <p className="rounded-2xl border border-line p-6 text-muted">Матеріалів не знайдено.</p>}
  </>;
}
