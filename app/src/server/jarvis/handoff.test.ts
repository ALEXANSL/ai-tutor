import { beforeEach, expect, it, vi } from "vitest";
import { addDecision, newSession, type BrainstormSession } from "@/lib/brainstorm";
import type { AssignmentStore } from "./assignment";

const m = vi.hoisted(() => ({ rows: new Map<string, unknown>(), room: null as unknown, prs: [] as unknown[], fail: false, rules: [] as string[], add: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/brainstorm/backlog", () => ({ privateWords: async () => ["Оля"] }));
vi.mock("./lessons", () => ({ rulesFor: async () => (o: string) => m.rules.map(r => `${r} (${o})`), addLesson: m.add }));
vi.mock("@/server/brainstorm/pr-review", () => ({ planEvidence: async () => m.prs }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: (family: string) => ({ select: () => ({ eq: () => ({ in: (_: string, ids: string[]) => ({
  returns: async () => ({ data: ids.filter(i => m.rows.has(`${family}/${i}`)).map(i => ({ id: i, payload: m.rows.get(`${family}/${i}`) })), error: m.fail ? {} : null }),
}) }) }) }) }));
vi.mock("@/server/brainstorm/service", () => ({
  loadSession: async () => m.room,
  change: async (_f: string, _i: string, apply: (s: unknown) => unknown) => (m.room = await apply(m.room)),
}));
vi.mock("./assignment", async load => ({
  ...await load<typeof import("./assignment")>(),
  assignmentStore: (family: string, id: string): AssignmentStore => ({
    async read() { if (m.fail) throw Error("db"); return structuredClone(m.rows.get(`${family}/${id}`) ?? null); },
    async commit(expected, next) {
      const key = `${family}/${id}`, now = m.rows.get(key) as { version: number } | undefined;
      if ((now?.version ?? 0) !== expected) return false;
      m.rows.set(key, structuredClone(next));
      return true;
    },
  }),
}));
import { acceptByRule, acceptWork, advance, checkResults, handOver, handoffId, handoffs, learn, returnWork, tasksForParent, undoAccepted, withdraw } from "./handoff";

const id = "00000000-0000-4000-8000-000000000001", V1 = "2026-12-20T10:00:00.000Z", V2 = "2026-12-21T10:00:00.000Z";
const task = (n: string, owner: "claude" | "codex", dependsOn: string[] = []) => ({ id: n, title: `Крок ${n}`, owner, why: "Бо Оля просила", area: ["app/x"], dependsOn, acceptance: ["є тест"] });
const plan = (createdAt: string) => ({ goal: "Мета", tasks: [task("T1", "codex"), task("T2", "claude", ["T1"])], needsAlex: [], notes: "Нотатка", drafter: "a", reviewer: "b", costUsd: 0, createdAt });
const room = () => m.room as BrainstormSession;
const answered = (status: "approved" | "returned", at = V1) => [{ plan: at, goal: "Мета", status, at }];
const seen = async (t = "T1", earlier = false) => {
  const all = await handoffs("fam", room());
  const h = (earlier ? all.earlier : all.current).find(x => x.task === t)!;
  return { plan: h.plan, task: h.task, version: h.version };
};
const state = async (t = "T1") => (await handoffs("fam", room())).current.find(h => h.task === t)!;
const later = () => new Date(Date.now() + 60_000).toISOString();
const pr = (o: object = {}) => ({ number: 7, taskId: "T1", branch: "codex/t1", committedAt: later(), ...o });

beforeEach(() => {
  m.rows.clear(); m.prs = []; m.fail = false; m.rules = []; m.add.mockReset();
  m.room = { ...newSession(id, "Питання?", 3, V1), devPlan: plan(V1), planAnswers: answered("approved") };
});

it("hands a task over once, however many devices press the button", async () => {
  const first = await seen();
  await Promise.all([handOver("fam", id, first), handOver("fam", id, first)]);
  await handOver("fam", id, first);
  expect(m.rows.size).toBe(1);
  expect(await state()).toMatchObject({ phase: "delivered", version: 2 });
  expect(room().handoffs).toEqual([{ plan: V1, task: "T1", title: "Крок T1", owner: "codex" }]);
});
it("refuses without an approval, for a private room, a changed plan, an unknown task and an unmet dependency", async () => {
  await expect(handOver("fam", id, await seen("T2"))).rejects.toThrow("Спершу прийми T1");
  await expect(handOver("fam", id, { plan: V2, task: "T1", version: 0 })).rejects.toThrow("План уже змінився");
  await expect(handOver("fam", id, { plan: V1, task: "T9", version: 0 })).rejects.toThrow("Стан завдання");
  m.room = { ...room(), planAnswers: answered("returned") };
  await expect(handOver("fam", id, { plan: V1, task: "T1", version: 0 })).rejects.toThrow("не погоджено");
  m.room = { ...room(), planAnswers: answered("approved"), private: true };
  await expect(handOver("fam", id, { plan: V1, task: "T1", version: 0 })).rejects.toThrow("приватна");
  expect(m.rows.size).toBe(0);
  expect(room().handoffs).toBeUndefined();
});
it("gives the agent a minimal text without the child's name or the discussion", async () => {
  m.room = addDecision({ ...room(), messages: [{ round: 1, speaker: "alex", text: "Таємна репліка", at: V1 }] } as BrainstormSession, { id: "d", text: "Лише безкоштовно" }, V1);
  expect((await state()).pack).toBeUndefined();
  await handOver("fam", id, await seen());
  const { pack } = await state();
  for (const text of ["Codex", "Крок T1", V1, "є тест", "Лише безкоштовно", "[plan 00000000 T1]", "codex/"]) expect(pack).toContain(text);
  expect(pack).not.toMatch(/Оля|Таємна|Нотатка|Крок T2/);
});
it("takes only a fresh pull request from the owner's branch as a result", async () => {
  await handOver("fam", id, await seen());
  for (const bad of [pr({ taskId: "T2" }), pr({ branch: "feature/t1" }), pr({ committedAt: "2026-12-20T09:00:00Z" }), pr({ committedAt: "" })]) {
    m.prs = [bad];
    expect(await checkResults("fam", id)).toBe(0);
    expect((await state()).phase).toBe("delivered");
  }
  m.prs = [pr()];
  expect(await checkResults("fam", id)).toBe(1);
  expect(await state()).toMatchObject({ phase: "review", pr: 7 });
  expect(await checkResults("fam", id)).toBe(0);
  await acceptWork("fam", id, await seen());
  expect((await state()).phase).toBe("verified");
  expect((await state("T2")).blocked).toBeUndefined();
});
it("returns work with a remark and does not count the old result again", async () => {
  await handOver("fam", id, await seen());
  m.prs = [pr()];
  await checkResults("fam", id);
  const old = await seen();
  await returnWork("fam", id, old, "Додай тест");
  await expect(acceptWork("fam", id, old)).rejects.toThrow("Стан завдання");
  expect(await state()).toMatchObject({ phase: "assigned", remark: "Додай тест" });
  await handOver("fam", id, await seen());
  expect((await state()).pack).toContain("Додай тест");
  m.prs = [pr({ committedAt: "2026-12-20T09:00:00Z" })];
  expect(await checkResults("fam", id)).toBe(0);
});
it("stops counting on a task once the approval is gone, and lets it be withdrawn", async () => {
  await handOver("fam", id, await seen());
  m.prs = [pr()];
  m.room = { ...room(), planAnswers: answered("returned") };
  expect((await state()).pack).toBeUndefined();
  await expect(checkResults("fam", id)).rejects.toThrow("не погоджено");
  await withdraw("fam", id, await seen());
  expect(await state()).toMatchObject({ phase: "assigned", remark: undefined });
});
it("blocks a new plan while a task is still out under the old one", async () => {
  await handOver("fam", id, await seen());
  m.room = { ...room(), devPlan: plan(V2), planAnswers: [...answered("approved"), ...answered("approved", V2)] };
  expect((await handoffs("fam", room())).earlier).toMatchObject([{ plan: V1, task: "T1", phase: "delivered" }]);
  await expect(handOver("fam", id, await seen())).rejects.toThrow("попередньою версією");
  await withdraw("fam", id, await seen("T1", true));
  await handOver("fam", id, await seen());
  expect(await state()).toMatchObject({ plan: V2, phase: "delivered" });
});
it("does not read a failed log as a free task", async () => {
  const first = await seen();
  m.fail = true;
  await expect(handoffs("fam", room())).rejects.toThrow("db");
  await expect(handOver("fam", id, first)).rejects.toThrow("db");
});
it("withdraws a task whose result was recorded only half way", async () => {
  await handOver("fam", id, await seen());
  const { applyAssignment, assignmentStore } = await import("./assignment");
  const store = assignmentStore("fam", handoffId(id, V1, "T1"));
  await applyAssignment(store, "codex", { kind: "accept", expected: 2, requestId: crypto.randomUUID() });
  expect((await state()).phase).toBe("working");
  await withdraw("fam", id, await seen());
  expect((await state()).phase).toBe("assigned");
  await handOver("fam", id, await seen());
  expect((await state()).phase).toBe("delivered");
  expect(await state()).toMatchObject({ version: 6 });
});
it("tells the parent about a result, and about a task that lost its approval", async () => {
  const ask = (o: object = {}, now?: Date) => tasksForParent("fam", [{ id, plan: V1, approved: true, handoffs: room().handoffs, ...o }], now);
  await handOver("fam", id, await seen());
  expect(await ask()).toEqual([]);
  expect(await ask({ approved: false })).toMatchObject([{ kind: "recall", text: "T1. Крок T1", roomId: id }]);
  expect(await ask({ plan: V2 })).toMatchObject([{ kind: "recall" }]);
  m.prs = [pr()];
  await checkResults("fam", id);
  // The agents have a day to settle it themselves, unless the parent wants to be asked.
  expect(await ask()).toEqual([]);
  expect(await ask({ askAll: true })).toMatchObject([{ kind: "result" }]);
  expect(await ask({}, new Date(Date.now() + 25 * 3_600_000))).toMatchObject([{ kind: "result" }]);
  await acceptWork("fam", id, await seen());
  expect(await ask()).toEqual([]);
  expect(await ask({ approved: false })).toEqual([]);
  m.fail = true;
  await expect(ask()).rejects.toThrow("журнал");
});

const review = (o: object = {}) => ({ pr: 7, sha: "s", title: "", taskId: "T1", state: "done", reviews: [], verdict: "approve", costUsd: 0, at: V1, ...o });
const merged = (o: object = {}) => pr({ sha: "s", merged: true, ...o });
/** T1 has a merged result that all three AIs approved. */
async function ready() {
  await handOver("fam", id, await seen());
  m.prs = [merged()];
  await checkResults("fam", id);
  m.room = { ...room(), prReviews: [review()] };
}
it("accepts a proven result once by itself, and says so in the log", async () => {
  await ready();
  expect((await Promise.all([acceptByRule("fam", id), acceptByRule("fam", id)])).reduce((a, b) => a + b)).toBe(1);
  expect(await acceptByRule("fam", id)).toBe(0);
  expect(await state()).toMatchObject({ phase: "verified", byRule: true });
});
it("does not mark the parent's own acceptance as done by itself", async () => {
  await ready();
  await acceptWork("fam", id, await seen());
  expect((await state()).byRule).toBeUndefined();
  await expect(undoAccepted("fam", id, await seen(), "Не те")).rejects.toThrow("Стан завдання");
});
it("never accepts what is not proven", async () => {
  await ready();
  for (const [prs, reviews] of [
    [[merged({ merged: false })], [review()]], [[merged({ sha: "new" })], [review()]], [[merged(), merged({ number: 8 })], [review()]], [[], [review()]],
    [[merged()], []], [[merged()], [review({ verdict: "changes" })]], [[merged()], [review({ missed: ["gemini"] })]], [[merged()], [review({ state: "running" })]],
  ]) {
    m.prs = prs!;
    m.room = { ...room(), prReviews: reviews };
    expect(await acceptByRule("fam", id)).toBe(0);
  }
  expect((await state()).phase).toBe("review");
});
it("does nothing by itself when asked to ask, for a private room or a plan that is not approved", async () => {
  await ready();
  const was = room();
  for (const o of [{ askAll: true }, { private: true }, { planAnswers: answered("returned") }]) {
    m.room = { ...was, ...o };
    expect(await acceptByRule("fam", id)).toBe(0);
    expect(await advance("fam", id)).toBe(0);
  }
});
it("stops an acceptance already on its way when the parent asks to be asked meanwhile", async () => {
  await ready();
  const prs = m.prs;
  Object.defineProperty(m, "prs", { configurable: true, get() { m.room = { ...room(), askAll: true }; return prs; } });
  try { expect(await acceptByRule("fam", id)).toBe(0); }
  finally { Object.defineProperty(m, "prs", { configurable: true, writable: true, value: [] }); }
  expect((await state()).phase).toBe("review");
});
it("hands over what can start, then the next task once the first is accepted", async () => {
  expect(await advance("fam", id)).toBe(1);
  expect(await advance("fam", id)).toBe(0);
  expect([(await state()).phase, (await state("T2")).phase]).toEqual(["delivered", "none"]);
  m.prs = [merged()];
  await checkResults("fam", id);
  m.room = { ...room(), prReviews: [review()] };
  await acceptByRule("fam", id);
  expect(await advance("fam", id)).toBe(1);
  expect((await state("T2")).phase).toBe("delivered");
});
it("sends returned work out again with the remark, but leaves a task taken back to the parent", async () => {
  await ready();
  await returnWork("fam", id, await seen(), "Додай тест");
  expect(await advance("fam", id)).toBe(1);
  expect((await state()).pack).toContain("Додай тест");
  await withdraw("fam", id, await seen());
  expect(await advance("fam", id)).toBe(0);
  await handOver("fam", id, await seen());
  expect((await state()).phase).toBe("delivered");
});
it("lets the other agent do a task and names it in the log", async () => {
  await handOver("fam", id, await seen());
  m.prs = [pr({ branch: "claude/t1" })];
  expect(await checkResults("fam", id)).toBe(1);
  expect(await state()).toMatchObject({ phase: "review", owner: "claude" });
  const at = await seen();
  await returnWork("fam", id, at, "Додай тест");
  await learn("fam", id, at, "Додай тест");
  expect(m.add.mock.calls[0]![1]).toMatchObject({ owners: ["claude"] });
});
it("asks here from now on when the parent returns what JARVIS accepted", async () => {
  await ready();
  await acceptByRule("fam", id);
  await undoAccepted("fam", id, await seen(), "Зламано меню");
  expect(await state()).toMatchObject({ phase: "assigned", remark: "Зламано меню" });
  expect(room().askAll).toBe(true);
  expect(await advance("fam", id)).toBe(0);
});
it("shows what JARVIS accepted for a week, in one line for a discussion", async () => {
  await ready();
  await acceptByRule("fam", id);
  const ask = (now?: Date, tasks = ["T1"]) => tasksForParent("fam", [{ id, plan: V1, approved: true, handoffs: tasks.map(t => ({ plan: V1, task: t, title: `Крок ${t}`, owner: "codex" as const })) }], now);
  expect(await ask()).toMatchObject([{ kind: "done", text: "T1. Крок T1" }]);
  m.rows.set(`fam/${handoffId(id, V1, "T2")}`, m.rows.get(`fam/${handoffId(id, V1, "T1")}`));
  expect(await ask(undefined, ["T1", "T2"])).toMatchObject([{ kind: "done", text: "Прийнято завдань: 2" }]);
  expect(await ask(new Date(Date.now() + 8 * 86_400_000))).toEqual([]);
});
it("puts the parent's standing rules for this agent into its task, without private words", async () => {
  m.rules = ["Не згадуй, що Оля хвора"];
  await handOver("fam", id, await seen());
  const { pack } = await state();
  expect(pack).toContain("Правила з попередніх перевірок");
  expect(pack).toContain("(codex)");
  expect(pack).not.toContain("Оля");
});
it("learns once from a returned result, for its own agent only", async () => {
  await handOver("fam", id, await seen());
  m.prs = [pr()];
  await checkResults("fam", id);
  const at = await seen();
  await returnWork("fam", id, at, "Додай тест");
  await learn("fam", id, at, "Додай тест");
  await learn("fam", id, at, "Додай тест");
  expect(m.add.mock.calls[0]).toEqual(["fam", { id: expect.any(String), text: "Додай тест", owners: ["codex"], source: { roomId: id, task: "T1", pr: 7 } }]);
  expect(m.add.mock.calls[1]).toEqual(m.add.mock.calls[0]);
  m.room = { ...room(), private: true };
  await expect(learn("fam", id, at, "Додай тест")).rejects.toThrow();
});
