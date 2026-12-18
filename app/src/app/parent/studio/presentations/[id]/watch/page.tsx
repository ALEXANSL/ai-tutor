import Link from "next/link";
import { notFound } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { getDeck } from "@/server/decks/store";
import { parentButton } from "@/app/parent/ui";
import { returnLabel, safeReturnTo } from "@/lib/return-to";

/**
 * D-215 (Alex 2026-12-18): «Переглянути MP4» used to open the bare video file, so the only way
 * back was the browser's own button. The video now plays inside the cabinet with an app
 * «Назад» that returns to the screen the parent came from (`?from=`, D-189).
 */
export default async function WatchDeckVideoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ from?: string }> }) {
  const { familyId } = await requireParentAccess();
  const { id } = await params;
  const from = safeReturnTo((await searchParams)?.from) ?? "/parent/studio/presentations";
  const deck = await getDeck(familyId, id);
  if (!deck) notFound();
  const mp4 = `/api/presentations/${id}/lesson.mp4?preview=1`;
  const ready = deck.state === "ready" && deck.video?.state === "ready";
  return <main className="mx-auto max-w-5xl space-y-4">
    <Link href={from} className={`${parentButton} inline-flex items-center`}>{returnLabel(from)}</Link>
    <h1 className="text-2xl font-bold break-words">{deck.title}</h1>
    {ready ? <>
      <video className="w-full rounded-2xl bg-black" src={`${mp4}&play=1`} controls autoPlay playsInline preload="metadata" />
      <p><a className="font-bold text-p-primary underline" href={mp4}>Завантажити MP4</a></p>
    </> : <p role="status">Відео цього уроку ще не готове.</p>}
  </main>;
}
