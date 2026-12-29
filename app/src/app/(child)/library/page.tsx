import { childShelves } from "@/server/audiobooks/child-shelves";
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
  const [books, audio, decks, subjects] = await Promise.all([
    libraryCatalog(familyId, query), listAudioCards(familyId, undefined, true), libraryDecks(familyId).catch(() => null), childShelves(familyId).catch(()=>null),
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
    {!subjects ? <p role="status">Полиці уроків тимчасово недоступні.</p> : <div className="grid items-start gap-3 sm:grid-cols-2">
      {(["school_subject","course"] as const).map(kind=>{
        const list = subjects.filter(s=>s.kind===kind);
        return list.length>0 && <details name="library-lessons" key={kind} className="rounded-3xl border-b-4 border-secondary bg-surface p-4 open:col-span-full">
          <summary className="cursor-pointer py-3 text-lg font-extrabold">{kind==="course"?"🎓 Мої курси":"📘 Уроки за предметами"} · {list.length}</summary>
          <div className="grid gap-3 md:grid-cols-2">{list.map(s=><div key={s.id} className="rounded-2xl bg-bg p-4">
            <h2 className="font-extrabold">{s.name}</h2>
            <Link className="inline-flex min-h-12 items-center pr-4 font-bold" href={"/subject/"+s.id}>Усі уроки →</Link>
            {s.extended && <Link className="inline-flex min-h-12 items-center font-bold" href={"/subject/"+s.id+"?show=extended"}>Розширені уроки →</Link>}
          </div>)}</div>
        </details>;
      })}
    </div>}
    <LibraryCatalog books={books} decks={results} parent={false} />
    <Link href="/videos" className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border-2 border-secondary bg-surface px-5 text-lg font-extrabold"><span>🎬 Відеотека · відеоуроки, серії, мультфільми</span><span aria-hidden="true">→</span></Link>
    {!!cards.length && <details className="rounded-3xl bg-surface p-4"><summary className="cursor-pointer py-3 text-xl font-extrabold">🎧 Можна слухати · {cards.length}</summary><AudioCards cards={cards} parent={false} /></details>}
  </main>;
}
