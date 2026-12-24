import Link from "next/link";
import { notFound } from "next/navigation";
import { EvidencePanel, type EvidenceView } from "@/components/parent/jarvis/EvidencePanel";
import { displayTitle } from "@/lib/brainstorm";
import { requireParentAccess } from "@/server/auth/guards";
import { loadSession } from "@/server/brainstorm/service";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { roomMemory } from "@/server/jarvis/room-memory";
import { PageTitle } from "../../../ui";

export const dynamic = "force-dynamic";

/** JARVIS M1: what is known in this case and where it comes from. Read-only, no AI calls. */
export default async function RoomMemoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { familyId } = await requireParentAccess();
  const [room, timeZone] = await Promise.all([
    loadSession(familyId, id).catch(() => undefined),
    getFamilyTimezone(forFamily(familyId)),
  ]);
  if (room === null) notFound();
  const view: EvidenceView = room
    ? await roomMemory(familyId, room).then(r => ({ kind: "ready" as const, ...r })).catch(() => ({ kind: "failed" as const }))
    : { kind: "failed" };
  return (
    <>
      <PageTitle action={<Link href={`/parent/brainstorm/${id}`} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← До обговорення</Link>}>Пам’ять справи</PageTitle>
      {room && <p className="mb-1 font-bold wrap-anywhere">{displayTitle(room) || "Без назви"}</p>}
      <p className="mb-4 max-w-2xl text-sm text-p-muted">
        Висновки, домовленості ШІ та розбіжності з цього обговорення й тих, які воно продовжує. Висновки ШІ — це поради, а не твої рішення. Твої коментарі поки видно лише в самому обговоренні.
      </p>
      <EvidencePanel view={view} timeZone={timeZone} />
    </>
  );
}
