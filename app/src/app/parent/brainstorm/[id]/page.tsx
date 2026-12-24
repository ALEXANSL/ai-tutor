import Link from "next/link";
import { notFound } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { loadSession } from "@/server/brainstorm/service";
import { BrainstormRoom } from "@/components/parent/brainstorm/BrainstormRoom";
import { PageTitle } from "../../ui";

export const dynamic = "force-dynamic";
/** One round = three AI calls in parallel (up to ~2.5 min); the actions run on this page. */
export const maxDuration = 300;

export default async function BrainstormSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { familyId } = await requireParentAccess();
  const session = await loadSession(familyId, id);
  if (!session) notFound();
  return (
    <>
      <PageTitle action={
        <span className="flex flex-wrap items-center gap-4">
          <Link href="/parent/brainstorm" className="text-sm font-bold text-p-primary">← Усі обговорення</Link>
          <Link href={`/parent/brainstorm/${id}/memory`} className="text-sm font-bold text-p-primary">🧠 Пам’ять справи</Link>
          <Link href="/parent/brainstorm?new=1#new" className="text-sm font-bold text-p-primary">＋ Нове</Link>
        </span>
      }>Мозковий штурм ШІ</PageTitle>
      <BrainstormRoom initial={session} />
    </>
  );
}
