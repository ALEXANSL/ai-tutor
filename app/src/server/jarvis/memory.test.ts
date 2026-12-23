import { it } from "vitest";
import assert from "node:assert/strict";
import { readMemory, type MemoryAccess, type MemoryRecord } from "./memory";

const scope = { ownerId: "p", familyId: "f", projectId: "school", caseId: "one" };
const grants = ["a", "b", "c"].map(roomId => ({ roomId, fragmentId: "msg", sourceVersion: 1 }));
const access: MemoryAccess = { ...scope, role: "parent", privateMode: false, grants, revisions: new Map([["script", 1], ["voice", 1]]) };
const updated = { ...access, revisions: new Map([["script", 2], ["voice", 1]]) };
const record = (changes: Partial<MemoryRecord> = {}): MemoryRecord => ({
  ...scope, roomId: "a", fragmentId: "msg", sourceVersion: 1, itemId: "script",
  author: "owner", revision: 1, kind: "decision", channel: "text", final: true,
  state: "current", at: "2026-12-20T12:00:00Z", text: "Сценарій курсу", ...changes,
});
const empty = { items: [], approvals: [], conflicts: [] };

it("unifies three rooms, deduplicates retries and ignores interim speech", () => {
  const revised = record({ roomId: "b", revision: 2, channel: "voice", text: "Нова версія" });
  const queue = record({ roomId: "c", itemId: "voice", kind: "approval" });
  const result = readMemory(updated, [record(), revised, queue, revised, record({ revision: 3, final: false, channel: "voice" })], "НОВА");
  assert.deepEqual(result.items.map(x => x.roomId), ["b"]);
  assert.deepEqual(result.approvals.map(x => x.itemId), ["voice"]);
});
it("returns no evidence or queue metadata outside the granted scope", () => {
  for (const change of [{ familyId: "other" }, { ownerId: "other" }, { caseId: "two" },
    { projectId: "other" }, { fragmentId: "fake" }, { roomId: "fake" }, { sourceVersion: 2 }]) {
    assert.deepEqual(readMemory(access, [record({ kind: "approval", ...change })]), empty);
  }
  for (const role of ["child", "agent"] as const) assert.deepEqual(readMemory({ ...access, role }, [record()]), empty);
  assert.deepEqual(readMemory({ ...access, privateMode: true }, [record()]), empty);
  assert.deepEqual(readMemory({ ...access, grants: [] }, [record()]), empty);
});
it("does not resurrect withdrawn or superseded text through search", () => {
  for (const state of ["withdrawn", "current"] as const) {
    assert.deepEqual(readMemory(updated, [record({ revision: 2, state, text: "Заміна" }), record()], "курсу"), empty);
  }
});
it("keeps an owner decision regardless of agent arrival order", () => {
  const suggestion = record({ author: "agent", revision: 1, kind: "proposal", text: "Інша теза" });
  for (const rows of [[suggestion, record()], [record(), suggestion]]) {
    assert.equal(readMemory(access, rows).items[0]?.text, "Сценарій курсу");
  }
  assert.deepEqual(readMemory(access, [record({ author: "agent" })]), empty);
});
it("withholds conflicting approvals until a newer revision resolves them", () => {
  const rows = [record({ kind: "approval" }), record({ kind: "approval", text: "Інша версія" })];
  assert.deepEqual(readMemory(access, rows), { ...empty, conflicts: ["script"] });
  assert.deepEqual(readMemory(updated, [...rows, record({ revision: 2 })]).conflicts, []);
});
it("never falls back to stale evidence if the latest source is unavailable", () => {
  assert.deepEqual(readMemory(updated, [record(), record({ revision: 2, roomId: "hidden" })]), empty);
  assert.deepEqual(readMemory({ ...access, revisions: new Map() }, [record()]), empty);
});
