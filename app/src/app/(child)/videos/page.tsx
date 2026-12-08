import Link from "next/link";
import { requireLessonAccess } from "@/server/auth/guards";
import { listChildVideos } from "@/server/videos/child-library";
import { ChildVideoShelf } from "@/components/child/ChildVideoShelf";

/** D-170 «Відеотека»: all videos the child may watch, by category and subject. */
export default async function VideoLibraryPage({ searchParams }: { searchParams: Promise<{ c?: string; s?: string }> }) {
  const { familyId } = await requireLessonAccess();
  const { c, s } = await searchParams;
  const items = await listChildVideos(familyId).catch(() => null);
  return <main className="mx-auto max-w-6xl space-y-6 px-4 pb-32 pt-20 md:px-6">
    <Link href="/today" className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-4 font-bold">← На головну</Link>
    <header><h1 className="text-3xl font-extrabold">🎬 Відеотека</h1><p className="mt-2 text-muted">Відеоуроки, пізнавальні серії й мультфільми. Обери, що хочеш подивитись.</p></header>
    {items ? <ChildVideoShelf items={items} initialCategory={typeof c === "string" ? c : undefined} initialGroup={typeof s === "string" ? s : undefined} /> : <p role="status" className="text-muted">Не вдалося завантажити відео. Онови сторінку.</p>}
  </main>;
}
