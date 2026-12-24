import "server-only";
import { z } from "zod";
import { forFamily } from "@/server/db/family-scope";

const worker = z.enum(["codex", "claude"]);
// `jarvis` hands tasks over and accepts proven results (`advance`, `acceptByRule`); it never returns or withdraws work.
const actorSchema = z.enum(["parent", "jarvis", ...worker.options]);
type Actor = z.infer<typeof actorSchema>;
const base = { requestId: z.uuid(), expected: z.int().nonnegative() };
const instruction = z.string().trim().min(1).max(2000);
const command = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal("create"), instruction }),
  z.strictObject({ ...base, kind: z.literal("deliver") }),
  z.strictObject({ ...base, kind: z.literal("accept") }),
  z.strictObject({ ...base, kind: z.literal("start") }),
  z.strictObject({ ...base, kind: z.literal("release"), reason: instruction }),
  z.strictObject({ ...base, kind: z.literal("revoke"), reason: instruction }),
  z.strictObject({ ...base, kind: z.literal("confirmStop"), reason: instruction }),
  z.strictObject({ ...base, kind: z.literal("submit"), pr: z.int().positive() }),
  z.strictObject({ ...base, kind: z.literal("verify") }),
  z.strictObject({ ...base, kind: z.literal("revise"), instruction, reason: instruction }),
]);
const eventSchema = z.strictObject({
  seq: z.int().positive(), at: z.iso.datetime(), actor: actorSchema, command,
});
type Entry = z.infer<typeof eventSchema>;
type State = {
  phase: "empty" | "assigned" | "delivered" | "accepted" | "running" | "review" | "verified";
  revision: number;
  owner?: z.infer<typeof worker>;
  instruction?: string;
  pr?: number;
  stopPending?: z.infer<typeof worker>;
};
const empty: State = { phase: "empty", revision: 0 };

function transition(s: State, { actor, command: c }: Entry): State | null {
  const parent = actor === "parent";
  if (s.stopPending && c.kind !== "confirmStop") return null;
  switch (c.kind) {
    case "create":
      return (parent || actor === "jarvis") && s.phase === "empty" ? { phase: "assigned", instruction: c.instruction, revision: 1 } : null;
    case "deliver":
      return (parent || actor === "jarvis") && s.phase === "assigned" ? { ...s, phase: "delivered" } : null;
    case "accept":
      return actor !== "parent" && actor !== "jarvis" && s.phase === "delivered" ? { ...s, phase: "accepted", owner: actor } : null;
    case "start":
      return actor === s.owner && s.phase === "accepted" ? { ...s, phase: "running" } : null;
    case "release":
      // Only the current worker can acknowledge it has stopped.
      return actor === s.owner && (s.phase === "accepted" || s.phase === "running")
        ? { phase: "assigned", revision: s.revision, instruction: s.instruction } : null;
    case "revoke":
      return parent && s.owner && (s.phase === "accepted" || s.phase === "running")
        ? { phase: "assigned", revision: s.revision, instruction: s.instruction, stopPending: s.owner } : null;
    case "confirmStop":
      return parent && s.phase === "assigned" && s.stopPending
        ? { phase: "assigned", revision: s.revision, instruction: s.instruction } : null;
    case "submit":
      return actor === s.owner && s.phase === "running" ? { ...s, phase: "review", pr: c.pr } : null;
    case "verify":
      return (parent || actor === "jarvis") && s.phase === "review" ? { ...s, phase: "verified" } : null;
    case "revise":
      if (!parent || ["empty", "accepted", "running"].includes(s.phase)) return null;
      return { phase: "assigned", revision: s.revision + 1, instruction: c.instruction };
  }
}

const limit = 256;
const snapshot = z.strictObject({ version: z.int().positive(), events: z.array(eventSchema).min(1).max(limit) });
type Snapshot = z.infer<typeof snapshot>;
export interface AssignmentStore {
  read(): Promise<unknown>;
  // Insert if absent for version 0, otherwise update only the expected version.
  commit(expected: number, next: Snapshot): Promise<boolean>;
}

export async function readAssignment(store: AssignmentStore) {
  const raw = await store.read();
  if (raw === null) return { version: 0, events: [] as Entry[], state: empty };
  const parsed = snapshot.safeParse(raw);
  if (!parsed.success || parsed.data.version !== parsed.data.events.length) throw Error("invalid_history");
  const seen = new Set<string>();
  let state = empty;
  for (const [index, e] of parsed.data.events.entries()) {
    const next = transition(state, e);
    if (!next || e.seq !== index + 1 || e.command.expected !== index || seen.has(e.command.requestId.toLowerCase())) {
      throw Error("invalid_history");
    }
    seen.add(e.command.requestId.toLowerCase());
    state = next;
  }
  return { ...parsed.data, state };
}

// Actor and family are supplied by trusted server code, never by the command body.
export async function applyAssignment(store: AssignmentStore, actor: Actor, body: unknown) {
  actorSchema.parse(actor);
  const c = command.parse(body);
  c.requestId = c.requestId.toLowerCase();
  const current = await readAssignment(store);
  function conflict(latest: typeof current) {
    const old = latest.events.find(e => e.command.requestId.toLowerCase() === c.requestId);
    if (!old) return { status: "stale" as const, latest };
    if (old.actor !== actor || JSON.stringify({ ...old.command, requestId: c.requestId }) !== JSON.stringify(c)) {
      return { status: "key_conflict" as const, latest };
    }
    return { status: "replayed" as const, seq: old.seq, latest };
  }
  if (c.expected !== current.version || current.events.some(e => e.command.requestId.toLowerCase() === c.requestId)) {
    return conflict(current);
  }
  if (current.version >= limit) return { status: "history_full" as const, latest: current };
  const event = { seq: current.version + 1, at: new Date().toISOString(), actor, command: c };
  const state = transition(current.state, event);
  if (!state) return { status: "blocked" as const, latest: current };
  // Preserve room for start, submit and verify (or revoke + confirmStop).
  const reserve = { empty: 0, assigned: 0, delivered: 4, accepted: 3, running: 2, review: 1, verified: 0 };
  if (event.seq + (state.stopPending ? 1 : reserve[state.phase]) > limit) {
    return { status: "history_full" as const, latest: current };
  }
  const next = { version: event.seq, events: [...current.events, event] };
  if (!await store.commit(current.version, next)) {
    const latest = await readAssignment(store);
    if (!latest.version && !current.version) return { status: "id_unavailable" as const, latest };
    return conflict(latest);
  }
  return { status: "applied" as const, seq: event.seq, latest: { ...next, state } };
}

export const ASSIGNMENT_TYPE = "jarvis.assignment";
const type = ASSIGNMENT_TYPE;
export function assignmentStore(familyId: string, caseId: string): AssignmentStore {
  const id = z.uuid().parse(caseId);
  const db = forFamily(z.uuid().parse(familyId));
  return {
    async read() {
      const { data, error } = await db.select("jobs", "payload").eq("type", type).eq("id", id)
        .maybeSingle<{ payload: unknown }>();
      if (error) throw Error("assignment_read_failed");
      if (data && data.payload == null) throw Error("invalid_history");
      return data ? data.payload : null;
    },
    async commit(expected, payload) {
      if (expected === 0) {
        const { error } = await db.insert("jobs", { id, type, status: "done", payload });
        if (error?.code === "23505") return false;
        if (error) throw Error("assignment_insert_failed");
        return true;
      }
      const { data, error } = await db.update("jobs", { payload }).eq("type", type).eq("id", id)
        .eq("payload->>version", String(expected)).select("id");
      if (error) throw Error("assignment_write_failed");
      return data?.length === 1;
    },
  };
}
