import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseMemory } from "@/components/parent/jarvis/CaseMemory";
import { CaseLinks } from "@/components/parent/jarvis/CaseLinks";
import { DeferredIdeas } from "@/components/parent/jarvis/DeferredIdeas";
import { RightsPanel } from "@/components/parent/jarvis/RightsPanel";
import { TaskHandoffs } from "@/components/parent/jarvis/TaskHandoffs";
import type { EvidenceView } from "@/components/parent/jarvis/EvidencePanel";
import { localDate } from "@/lib/ai-news";
import { displayTitle, planAnswer } from "@/lib/brainstorm";
import { openIdeas, returned } from "@/lib/deferred-ideas";
import { grantState } from "@/lib/grant";
import { offerFor, tryRule } from "@/lib/grant-trial";
import { requireParentAccess } from "@/server/auth/guards";
import { listSessions, loadSession } from "@/server/brainstorm/service";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { handoffs } from "@/server/jarvis/handoff";
import { pastCases } from "@/server/jarvis/trial";
import { roomMemory } from "@/server/jarvis/room-memory";
import { PageTitle } from "../../../ui";

export const dynamic = "force-dynamic";

/** JARVIS M1: what is known in this case and where it comes from. No AI calls. */
export default async function RoomMemoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { familyId } = await requireParentAccess();
  const [room, timeZone, others] = await Promise.all([
    loadSession(familyId, id).catch(() => undefined),
    getFamilyTimezone(forFamily(familyId)),
    listSessions(familyId).catch(() => null),
  ]);
  if (room === null) notFound();
  const view: EvidenceView = room
    ? await roomMemory(familyId, room).then(r => ({ kind: "ready" as const, ...r })).catch(() => ({ kind: "failed" as const }))
    : { kind: "failed" };
  const tasks = room?.devPlan && !room.private ? await handoffs(familyId, room).catch(() => null) : undefined;
  const now = new Date();
  const approved = room ? planAnswer(room)?.status === "approved" : false;
  const rights = room && !room.private && (room.acceptGrant || approved);
  const state = room?.acceptGrant && grantState(room.acceptGrant, now);
  const past = rights ? await pastCases(familyId).catch(() => null) : [];
  // Proposed only where it could apply: an approved plan, its own agents, and no right in force or on pause.
  const offer = room && past && approved && (!state || state === "expired" || state === "spent")
    ? offerFor(past, [...new Set(room.devPlan!.tasks.map(t => t.owner))], room.grantDeclined, now) : [];
  const today = localDate(now, timeZone);
  return (
    <>
      <PageTitle action={<Link href={`/parent/brainstorm/${id}`} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← До обговорення</Link>}>Пам’ять справи</PageTitle>
      {room && <p className="mb-1 font-bold wrap-anywhere">{displayTitle(room) || "Без назви"}</p>}
      <p className="mb-4 max-w-2xl text-sm text-p-muted">
        Висновки, домовленості ШІ та розбіжності з цього обговорення й тих, які воно продовжує. Висновки ШІ — це поради, доки ти не прийняв їх як рішення. Твої коментарі поки видно лише в самому обговоренні.
      </p>
      <CaseMemory sessionId={id} view={view} timeZone={timeZone} />
      {room && tasks !== undefined && <TaskHandoffs sessionId={id} approved={approved} view={tasks} timeZone={timeZone} />}
      {/* A given right stays visible even when the plan is no longer approved, so that it can always be taken back. */}
      {room && rights && <RightsPanel key={room.acceptGrant?.at ?? "none"} sessionId={id} timeZone={timeZone} grant={room.acceptGrant} state={state}
        offer={offer} trials={past && (["claude", "codex"] as const).flatMap(o => tryRule(past, o, now) ?? [])} />}
      {room && <CaseLinks sessionId={id} earlier={room.basedOn?.title} isPrivate={room.private === true}
        choices={others && others.filter(o => o.id !== id && !o.private).map(o => ({ id: o.id, title: displayTitle(o) || "Без назви" }))} />}
      {room && !room.private && <DeferredIdeas sessionId={id} today={today} planOpen={planAnswer(room)?.status !== "approved"}
        ideas={openIdeas(room).map(i => ({ ...i, back: returned(i, room.planAnswers ?? null, today, timeZone) }))} />}
    </>
  );
}
