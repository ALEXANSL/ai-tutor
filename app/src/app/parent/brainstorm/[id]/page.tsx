import { roomBack } from "@/lib/jarvis";
import { notFound } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { loadSession } from "@/server/brainstorm/service";
import { BrainstormRoom } from "@/components/parent/brainstorm/BrainstormRoom";
import { roomMemory } from "@/server/jarvis/room-memory";

export const dynamic = "force-dynamic";
/** One round = three AI calls in parallel (up to ~2.5 min); the actions run on this page. */
export const maxDuration = 300;

export default async function BrainstormSessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { familyId } = await requireParentAccess();
  const session = await loadSession(familyId, id);
  if (!session) notFound();
  const back = roomBack(id, await searchParams);
  const known = session.private ? { decisions: [], open: 0 } : await roomMemory(familyId, session).then(({ memory }) => memory.status !== "ready" ? null : {
    decisions: memory.items.filter(i => i.kind === "decision").map(i => i.text), open: memory.items.filter(i => i.kind === "question" && i.author === "agent").length,
  }).catch(() => null);
  return <BrainstormRoom key={id} initial={session} known={known} back={back} />;
}
