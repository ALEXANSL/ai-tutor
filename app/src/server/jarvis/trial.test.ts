import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rooms: [] as object[], logs: new Map<string, unknown>(), fail: false, write: vi.fn(), families: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: async () => [] }));
vi.mock("@/server/brainstorm/pr-review", () => ({ planEvidence: m.write }));
vi.mock("@/server/brainstorm/service", () => ({ change: m.write, loadSession: m.write }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: (family: string) => {
  m.families.push(family);
  const rooms = { not: () => rooms, order: () => rooms, limit: () => rooms, returns: async () => ({ data: structuredClone(m.rooms), error: m.fail ? {} : null }) };
  return { insert: m.write, update: m.write, delete: m.write, select: () => ({ eq: (_: string, type: string) => (type === "brainstorm.session" ? rooms : {
    in: (_f: string, ids: string[]) => ({ returns: async () => ({ data: ids.filter(i => m.logs.has(i)).map(id => ({ id, payload: m.logs.get(id) })), error: null }) }),
  }) }) };
} }));
import { applyAssignment, type AssignmentStore } from "./assignment";
import { WITHDRAWN, handoffId } from "./handoff";
import { pastCases } from "./trial";

const ROOM = "00000000-0000-4000-8000-000000000001", PLAN = "2026-12-20T10:00:00.000Z";
const at = (min: number) => new Date(Date.parse(PLAN) + min * 60_000).toISOString();
const review = (min: number, o: object = {}) => ({ pr: 7, sha: `s${min}`, title: "", taskId: "T1", state: "done", verdict: "approve", missed: [], reviews: [], costUsd: 0, at: at(min), ...o });
const round = [["parent", { kind: "deliver" }], ["codex", { kind: "accept" }], ["codex", { kind: "start" }], ["codex", { kind: "submit", pr: 7 }]] as const;
const back = (reason: string) => ["parent", { kind: "revise", instruction: "x", reason }] as const;
const yes = ["parent", { kind: "verify" }] as const, byRule = ["jarvis", { kind: "verify" }] as const;

/** Step n of the log happens at minute n; the first round is delivered at minute 1 and submitted at minute 4. */
async function log(...steps: (readonly [string, object])[]) {
  let saved: { version: number; events: { at: string }[] } | null = null;
  const store: AssignmentStore = { read: async () => saved, commit: async (_e, next) => { saved = structuredClone(next); saved.events.at(-1)!.at = at(saved.version - 1); return true; } };
  for (const [i, [actor, c]] of [["parent", { kind: "create", instruction: "x" }] as const, ...steps].entries()) {
    const r = await applyAssignment(store, actor as "parent", { ...c, expected: i, requestId: crypto.randomUUID() });
    if (r.status !== "applied") throw new Error(`${i} ${r.status}`);
  }
  m.logs.set(handoffId(ROOM, PLAN, "T1"), saved);
}
const room = (reviews: object[] | null, o: object = {}) => { m.rooms = [{ id: ROOM, private: null, reviews, handoffs: [{ plan: PLAN, task: "T1", title: "Крок", owner: "codex" }], ...o }]; };
beforeEach(() => { m.rooms = []; m.logs.clear(); m.fail = false; m.families = []; m.write.mockReset(); });

it("tells what the rule would have done by the reviews known before the answer", async () => {
  await log(...round, yes);
  for (const [reviews, rule] of [
    [[review(4)], true], [null, false], [[review(6)], false], [[review(0)], false], [[review(4, { pr: 8 })], false],
    [[review(4, { verdict: "changes" })], false], [[review(4, { missed: ["gemini"] })], false], [[review(4, { state: "error" })], false],
    [[review(3), review(4, { verdict: "changes" })], false],
  ] as const) {
    room(reviews as object[] | null);
    expect(await pastCases("fam")).toMatchObject([{ owner: "codex", roomId: ROOM, task: "T1", at: at(5), rule, returned: false }]);
  }
});
it("counts each round once and does not carry an old approval into the next one", async () => {
  await log(...round, back("Немає тесту"), ...round, yes);
  room([review(4)]);
  expect(await pastCases("fam")).toMatchObject([{ rule: true, returned: true, late: false, remark: "Немає тесту" }, { rule: false, returned: false }]);
});
it("marks a result sent back after it was accepted, and leaves out one taken back unanswered", async () => {
  await log(...round, byRule, back("Зламано меню"));
  room([review(4)]);
  expect(await pastCases("fam")).toMatchObject([{ at: at(5), rule: true, returned: true, late: true, remark: "Зламано меню" }]);
  await log(...round, back(WITHDRAWN));
  expect(await pastCases("fam")).toEqual([]);
});
it("leaves out private discussions, stays in the family and writes nothing", async () => {
  await log(...round, yes);
  room([review(4)], { private: true });
  expect(await pastCases("fam")).toEqual([]);
  room([review(4)]);
  await pastCases("fam");
  expect(new Set(m.families)).toEqual(new Set(["fam"]));
  expect(m.write).not.toHaveBeenCalled();
});
it("does not read a failure as an empty past", async () => {
  m.fail = true;
  await expect(pastCases("fam")).rejects.toThrow("минулі роботи");
});
