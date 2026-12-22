import { LibraryReturn } from "@/components/library/LibraryReturn";
import { audioLabel } from "@/lib/library-shelves";
import { libraryBook } from "@/server/audiobooks/library";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireLessonAccess } from "@/server/auth/guards";
import { listAudioCards, readAudioPart } from "@/server/audiobooks/store";
import { AudiobookPlayer } from "@/components/library/AudiobookPlayer";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { familyId } = await requireLessonAccess(); const { id } = await params; if (!z.string().uuid().safeParse(id).success) notFound();
  const part = await readAudioPart(familyId, id); if (!part || !part.published || part.state !== "ready") notFound();
  const book = part.request.lesson ? null : await libraryBook(familyId, part.request.materialId).catch(() => null);
  const label = audioLabel(part.request.title, part.bookTitle, book?.title);
  const next = part.request.lesson ? null : (await listAudioCards(familyId, part.request.materialId, true)).filter(c => c.from > part.sourceTo).sort((a, b) => a.from - b.from)[0];
  return <main className="mx-auto max-w-3xl space-y-6 px-4 pb-32 pt-20"><LibraryReturn /><Link href={part.request.lesson ? `/subject/${part.request.lesson.subjectId}` : `/library/${part.request.materialId}`} className="inline-flex min-h-11 items-center font-bold text-primary">{part.request.lesson ? "← До уроків предмета" : "← До книги"}</Link><header><h1 className="text-2xl font-extrabold">{label.title}</h1><p className="mt-2 text-muted">{label.bookTitle}{part.author ? ` · ${part.author}` : ""}</p></header><AudiobookPlayer id={id} segments={part.segments.map(s => ({ text: s.text, ready: s.ready }))} />{next && <Link href={`/audiobooks/${next.id}`} className="inline-flex min-h-12 items-center rounded-xl border border-line px-4 font-bold text-primary">Наступна готова частина: {audioLabel(next.title, next.bookTitle, book?.title).title} →</Link>}</main>;
}
