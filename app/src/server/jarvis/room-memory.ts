import "server-only";
import type { EvidenceSource } from "@/components/parent/jarvis/EvidencePanel";
import { currentDecisions, displayTitle, type BrainstormSession } from "@/lib/brainstorm";
import { loadSession } from "@/server/brainstorm/service";
import { readMemory, type MemoryRecord } from "./memory";

/** Longer chains are reported as incomplete instead of being cut silently. */
export const MAX_CASE_ROOMS = 10;

type Entry = Pick<MemoryRecord, "fragmentId" | "kind" | "author" | "at" | "text"> & Partial<Pick<MemoryRecord, "revision" | "state">>;

/**
 * What a discussion proves today. Only the parent's own record is a decision. The AIs' summary is
 * advice, never a decision or an approval request (docs/brainstorm/README.md).
 * The parent's comments have no matching kind in the read model and are left out rather than mislabelled.
 */
function entries(room: BrainstormSession): Entry[] {
  const decisions = (room.decisions ?? []).map((d): Entry => ({
    fragmentId: `decision-${d.id}`, kind: "decision", author: "owner", at: d.withdrawnAt ?? d.at, text: d.text,
    revision: d.withdrawnAt ? 2 : 1, state: d.withdrawnAt ? "withdrawn" : "current",
  }));
  // Accepted advice is shown once, as the decision.
  const accepted = new Set(currentDecisions(room).map(d => JSON.stringify([d.from, d.text])));
  return [...decisions, ...advice(room).filter(e => !accepted.has(JSON.stringify([`${room.id}-${e.fragmentId}`, e.text.trim()])))];
}

function advice(room: BrainstormSession): Entry[] {
  const { summary } = room;
  if (!summary) return [{ fragmentId: "question", kind: "question", author: "owner", at: room.createdAt, text: room.question }];
  // Renaming or archiving moves `updatedAt`, so the last AI turn dates the conclusion.
  const at = room.messages.findLast(m => m.speaker !== "alex")?.at ?? room.updatedAt;
  const agent = (name: string, kind: Entry["kind"], texts: string[]) =>
    texts.map((text, i): Entry => ({ fragmentId: `${name}-${String(i + 1).padStart(2, "0")}`, kind, author: "agent", at, text }));
  // Records of one moment are listed by id, so the prefix puts the conclusion first.
  return [
    ...agent("1-verdict", "proposal", [summary.verdict]),
    ...agent("2-agreed", "proposal", summary.agreed),
    ...agent("3-next", "proposal", summary.nextSteps),
    ...agent("4-disagreement", "question", summary.disagreements),
  ];
}

/**
 * Memory of one case: this discussion and the earlier ones it explicitly continues (`basedOn`).
 * Call only after requireParentAccess(). Isolation comes from the family-scoped loadSession: a room of
 * another family reads as missing. Read-only, no AI calls.
 */
export async function roomMemory(familyId: string, room: BrainstormSession) {
  const rooms = [room];
  const sources: EvidenceSource[] = [source(room)];
  const seen = new Set([room.id.toLowerCase()]);
  let previous = room.basedOn;
  while (previous && !seen.has(previous.id.toLowerCase())) {
    seen.add(previous.id.toLowerCase());
    const earlier = rooms.length < MAX_CASE_ROOMS ? await loadSession(familyId, previous.id).catch(() => null) : null;
    if (!earlier) {
      sources.push({ roomId: previous.id, label: previous.title, state: "unavailable" });
      break;
    }
    rooms.push(earlier);
    sources.push(source(earlier));
    previous = earlier.basedOn;
  }

  // One family has one cabinet, so the family is also the owner here.
  const scope = { familyId, ownerId: familyId, projectId: "ai-tutor", caseId: rooms.at(-1)!.id };
  const rows = rooms.flatMap(r => {
    // A summary changes only with new rounds, so the round is the version of the source.
    const version = Math.max(1, r.round);
    return entries(r).map((entry): MemoryRecord => ({
      revision: version, state: "current", ...scope, ...entry, roomId: r.id, sourceVersion: version,
      itemId: `${r.id}-${entry.fragmentId}`, channel: "text", final: true,
    }));
  });
  const memory = readMemory({
    ...scope, role: "parent", privateMode: false,
    grants: rows, revisions: new Map(rows.map(r => [r.itemId, r.revision])),
    ownerRevisions: new Map(rows.filter(r => r.author === "owner").map(r => [r.itemId, r.revision])),
  }, rows);
  return { memory, sources };
}

function source(room: BrainstormSession): EvidenceSource {
  return { roomId: room.id, label: displayTitle(room) || "Без назви", state: "current", href: `/parent/brainstorm/${room.id}` };
}
