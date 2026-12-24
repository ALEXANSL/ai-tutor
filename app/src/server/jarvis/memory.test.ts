import { it } from "vitest";
import assert from "node:assert/strict";
import { readMemory, type MemoryAccess, type MemoryRecord } from "./memory";

const scope = { ownerId: "p", familyId: "f", projectId: "school", caseId: "one" };
const grants = ["a", "b", "c"].map(roomId => ({ roomId, fragmentId: "msg", sourceVersion: 1 }));
const access: MemoryAccess = { ...scope, role: "parent", privateMode: false, grants, revisions: new Map([["script", 1], ["voice", 1]]), ownerRevisions: new Map([["script", 1], ["voice", 1]]) };
const at2 = new Map([["script", 2], ["voice", 1]]);
const updated = { ...access, revisions: at2, ownerRevisions: at2 };
/** Only "script" exists, so the unavailable count speaks about it alone. */
const only = (latest: number, owner?: number): MemoryAccess =>
  ({ ...access, revisions: new Map([["script", latest]]), ownerRevisions: new Map(owner ? [["script", owner]] : []) });
const record = (changes: Partial<MemoryRecord> = {}): MemoryRecord => ({
  ...scope, roomId: "a", fragmentId: "msg", sourceVersion: 1, itemId: "script",
  author: "owner", revision: 1, kind: "decision", channel: "text", final: true,
  state: "current", at: "2026-12-20T12:00:00Z", text: "Сценарій курсу",
  ...(changes.kind === "approval" ? { approval: changes.author === "agent" ? "pending" as const : "approved" as const } : {}), ...changes,
});
const none = { items: [], approvals: [], conflicts: [] };
const nothing = (unavailable: number) => ({ ...none, status: "ready", unavailable });
const denied = { ...none, status: "denied", unavailable: 0 };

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
    assert.deepEqual(readMemory(access, [record({ kind: "approval", ...change })]), nothing(2));
  }
  for (const role of ["child", "agent"] as const) assert.deepEqual(readMemory({ ...access, role }, [record()]), denied);
  assert.deepEqual(readMemory({ ...access, privateMode: true }, [record()]), { ...none, status: "private", unavailable: 0 });
  assert.deepEqual(readMemory({ ...access, grants: [] }, [record()]), nothing(2));
});
it("does not resurrect withdrawn or superseded text through search", () => {
  for (const state of ["withdrawn", "current"] as const) {
    assert.deepEqual(readMemory(updated, [record({ revision: 2, state, text: "Заміна" }), record()], "курсу"), nothing(1));
  }
});
it("keeps an owner decision regardless of agent arrival order", () => {
  const suggestion = record({ author: "agent", revision: 1, kind: "proposal", text: "Інша теза" });
  for (const rows of [[suggestion, record()], [record(), suggestion]]) {
    assert.equal(readMemory(access, rows).items[0]?.text, "Сценарій курсу");
  }
  assert.deepEqual(readMemory(access, [record({ author: "agent" })]), nothing(2));
});
it("withholds conflicting approvals until a newer revision resolves them", () => {
  const rows = [record({ kind: "approval" }), record({ kind: "approval", text: "Інша версія" })];
  assert.deepEqual(readMemory(access, rows), { ...nothing(1), conflicts: ["script"] });
  assert.deepEqual(readMemory(updated, [...rows, record({ revision: 2 })]).conflicts, []);
});
it("never falls back to stale evidence if the latest source is unavailable", () => {
  assert.deepEqual(readMemory(updated, [record(), record({ revision: 2, roomId: "hidden" })]), nothing(2));
  assert.deepEqual(readMemory({ ...access, revisions: new Map(), ownerRevisions: new Map() }, [record()]), nothing(0));
});

it("keeps the owner's decision when an agent writes a newer revision", () => {
  const agent = (changes: Partial<MemoryRecord>) => record({ author: "agent", revision: 2, kind: "proposal", text: "Інша теза", ...changes });
  const texts = (row: MemoryRecord) => readMemory(only(2, 1), [record(), row]).items.map(x => [x.author, x.text]);
  const decision = ["owner", "Сценарій курсу"];
  assert.deepEqual(texts(agent({})), [decision, ["agent", "Інша теза"]]);
  assert.deepEqual(texts(agent({ state: "withdrawn" })), [decision]);
  assert.deepEqual(texts(agent({ kind: "decision" })), [decision]);
});
it("does not bring back an older owner revision whose replacement is unreadable", () => {
  const rows = [record(), record({ revision: 2, roomId: "hidden" }), record({ author: "agent", revision: 3, kind: "proposal", text: "Інша теза" })];
  const result = readMemory(only(3, 2), rows);
  assert.deepEqual(result.items.map(x => x.author), ["agent"]);
  assert.equal(result.unavailable, 1);
});
it("tells an empty case from records that cannot be read, without naming them", () => {
  const request = record({ author: "agent", kind: "approval" });
  assert.deepEqual(readMemory({ ...only(1), revisions: new Map() }, []), nothing(0));
  for (const row of [{ ...request, roomId: "hidden" }, { ...request, at: "колись" }, { ...request, text: " " }]) {
    assert.deepEqual(readMemory(only(1), [row]), nothing(1));
  }
  assert.deepEqual(readMemory(only(1, 1), [record({ state: "withdrawn" })]), nothing(0));
  assert.equal(readMemory(only(1, 1), [record()], "немає такого").unavailable, 0);
});
it("gives every approval a status that only the owner can answer", () => {
  const request = record({ author: "agent", kind: "approval" });
  const statuses = (a: MemoryAccess, rows: MemoryRecord[]) => readMemory(a, rows).approvals.map(x => x.approval);
  assert.deepEqual(statuses(only(1), [request]), ["pending"]);
  for (const approval of ["approved", "returned", "deferred"] as const) {
    assert.deepEqual(statuses(only(2, 2), [request, record({ kind: "approval", revision: 2, approval })]), [approval]);
    assert.deepEqual(readMemory(only(1), [{ ...request, approval }]), nothing(1));
  }
  assert.deepEqual(readMemory(only(1), [{ ...request, approval: undefined }]), nothing(1));
  const resubmitted = [record({ kind: "approval", revision: 2, approval: "returned" }), { ...request, revision: 3, at: "2026-12-21T12:00:00Z" }];
  assert.deepEqual(statuses(only(3, 2), resubmitted), ["pending", "returned"]);
});
it("ignores the time format in duplicates and the apostrophe variant in search", () => {
  const rows = [record({ text: "Пам’ять курсу" }), record({ text: "Пам’ять курсу", at: "2026-12-20T14:00:00+02:00" })];
  const result = readMemory(only(1, 1), rows, "пам'ять");
  assert.deepEqual([result.items.length, result.conflicts], [1, []]);
});
