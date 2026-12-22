import Link from "next/link";
import { LibraryReturn } from "@/components/library/LibraryReturn";
import { requireLessonAccess } from "@/server/auth/guards";
import { libraryCatalog } from "@/server/audiobooks/library";
import { libraryDecks } from "@/server/audiobooks/library-decks";
import { listAudioCards } from "@/server/audiobooks/store";
import { LibraryCatalog } from "@/components/library/LibraryCatalog";
import { AudioCards } from "@/components/library/AudioCards";
import { LibrarySearch } from "@/components/library/LibrarySearch";
import { childAudio } from "@/lib/library-shelves";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; returnTo?: string }> }) {
  const { familyId } = await requireLessonAccess();
  const filters = await searchParams;
  const query = String(filters.q ?? "").slice(0, 120);
  const [books, audio, decks] = await Promise.all([
    libraryCatalog(familyId, query), listAudioCards(familyId, undefined, true), libraryDecks(familyId).catch(() => null),
  ]);
  const cards = childAudio(audio, books);
  const terms = query.trim().toLocaleLowerCase("uk").split(/\s+/);
  const results = decks?.filter(d => terms.every(t => (d.subject + " " + d.title).toLocaleLowerCase("uk").includes(t))) ?? [];
  return <main className="mx-auto max-w-5xl space-y-7 px-4 pb-32 pt-20 md:px-6">
    <LibraryReturn requested={filters.returnTo} />
    <h1 className="text-3xl font-extrabold">📚 Моя бібліотека</h1>
    <LibrarySearch books={books} cards={cards} decks={results} />
    {query && <Link href="/library" className="inline-flex min-h-11 items-center font-bold text-primary">Показати всі матеріали</Link>}
    {!decks && <p role="status">Презентації тимчасово недоступні.</p>}
    <LibraryCatalog books={books} decks={results} parent={false} />
    <Link href="/videos" className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border-2 border-secondary bg-surface px-5 text-lg font-extrabold"><span>🎬 Відеотека · відеоуроки, серії, мультфільми</span><span aria-hidden="true">→</span></Link>
    {!!cards.length && <section><h2 className="mb-4 text-xl font-extrabold">🎧 Можна слухати</h2><AudioCards cards={cards} parent={false} /></section>}
  </main>;
}
