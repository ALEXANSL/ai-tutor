import { conclusionOf, currentDecisions, displayTitle, type BrainstormSession } from "@/lib/brainstorm";

/** Longer chains are reported as incomplete instead of being cut silently. */
export const MAX_CASE_ROOMS = 10;

type Load = (id: string) => Promise<BrainstormSession | null>;

/** The discussions this one explicitly continues, nearest first. `missing` is the first one that could not be read or is private. */
export async function earlierRooms(room: BrainstormSession, load: Load) {
  const rooms: BrainstormSession[] = [];
  const seen = new Set([room.id.toLowerCase()]);
  let previous = room.private ? undefined : room.basedOn;
  while (previous && !seen.has(previous.id.toLowerCase())) {
    seen.add(previous.id.toLowerCase());
    const earlier = rooms.length + 1 < MAX_CASE_ROOMS ? await load(previous.id) : null;
    if (!earlier || earlier.private) return { rooms, missing: previous, hidden: Boolean(earlier) };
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
export async function withCase(s: BrainstormSession, load: Load): Promise<BrainstormSession> {
  if (!s.basedOn) return s;
  if (s.private) return { ...s, basedOn: undefined };
  const { rooms, hidden } = await earlierRooms(s, load);
  return {
    ...s, basedOn: rooms[0] ? { ...s.basedOn, verdict: conclusionOf(rooms[0]) } : hidden ? undefined : s.basedOn,
    earlierDecisions: rooms.flatMap(currentDecisions).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(d => d.text),
  };
}

/** Joins this discussion to an earlier one, or makes it a case of its own (`null`). No message is moved. */
export async function linkRoom(s: BrainstormSession, earlierId: string | null, load: Load): Promise<BrainstormSession> {
  if (!earlierId) {
    const own = { ...s };
    delete own.basedOn;
    return own;
  }
  const earlier = await load(earlierId);
  if (!earlier) throw new Error("Обговорення не знайдено.");
  if (s.private || earlier.private) throw new Error("Приватну розмову не можна під’єднати до справи.");
  const { rooms } = await earlierRooms(earlier, load);
  if ([earlier, ...rooms].some(r => r.id.toLowerCase() === s.id.toLowerCase())) throw new Error("Те обговорення саме продовжує це. Вибери інше.");
  return { ...s, basedOn: { id: earlier.id, title: displayTitle(earlier) || "Без назви", verdict: conclusionOf(earlier) } };
}
