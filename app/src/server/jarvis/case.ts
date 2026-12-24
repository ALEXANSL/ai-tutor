import { conclusionOf, currentDecisions, type BrainstormSession } from "@/lib/brainstorm";

/** Longer chains are reported as incomplete instead of being cut silently. */
export const MAX_CASE_ROOMS = 10;

/** The discussions this one explicitly continues, nearest first. `missing` is the first one that could not be read. */
export async function earlierRooms(room: BrainstormSession, load: (id: string) => Promise<BrainstormSession | null>) {
  const rooms: BrainstormSession[] = [];
  const seen = new Set([room.id.toLowerCase()]);
  let previous = room.basedOn;
  while (previous && !seen.has(previous.id.toLowerCase())) {
    seen.add(previous.id.toLowerCase());
    const earlier = rooms.length + 1 < MAX_CASE_ROOMS ? await load(previous.id) : null;
    if (!earlier) return { rooms, missing: previous };
    rooms.push(earlier);
    previous = earlier.basedOn;
  }
  return { rooms };
}

/**
 * What the AIs are told about the case: the earlier discussions as they are now, so a decision that was
 * changed, cancelled or forgotten there is not repeated here. Only for a prompt, never saved. A deleted
 * discussion leaves the conclusion this one was started with; a failed read stops the step before it is paid for.
 */
export async function withCase(s: BrainstormSession, load: (id: string) => Promise<BrainstormSession | null>): Promise<BrainstormSession> {
  if (!s.basedOn) return s;
  const { rooms } = await earlierRooms(s, load);
  return {
    ...s, basedOn: rooms[0] ? { ...s.basedOn, verdict: conclusionOf(rooms[0]) } : s.basedOn,
    earlierDecisions: rooms.flatMap(currentDecisions).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(d => d.text),
  };
}
