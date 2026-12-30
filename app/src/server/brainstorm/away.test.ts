import { beforeEach, expect, it, vi } from "vitest";
import { continueWith, newSession, type BrainstormSession } from "@/lib/brainstorm";

vi.mock("server-only", () => ({}));
/** Made-up discussions in memory; the AIs are imitated, nothing is paid for. */
const db = vi.hoisted(() => ({ rows: new Map<string, unknown>(), ask: vi.fn() }));
vi.mock("@/server/ai/router", () => ({ defaultRouterDeps: { providers: { structured: {} } }, callStructured: db.ask }));
vi.mock("@/server/studio/gemini", () => ({ geminiStudio: vi.fn() }));
vi.mock("@/server/brainstorm/materials", () => ({ buildAttachments: vi.fn(), libraryIndex: vi.fn() }));
vi.mock("@/server/brainstorm/backlog", () => ({ publishBacklogFiles: vi.fn() }));
const saved = (id: string) => db.rows.get(id) as BrainstormSession;
vi.mock("@/server/db/family-scope", () => ({
  getFamilyTimezone: async () => "UTC",
  forFamily: () => {
    const query = (table: string, write?: { payload: BrainstormSession }) => {
      const where: Record<string, string> = {};
      const q = {
        eq: (k: string, v: string) => { where[k] = v; return q; },
        maybeSingle: async () => ({ error: null, data: table === "jobs" ? (db.rows.has(where.id!) ? { payload: structuredClone(db.rows.get(where.id!)) } : null) : { role: where.role, params: {} } }),
        select: async () => {
          if ((db.rows.get(where.id!) as BrainstormSession | undefined)?.updatedAt !== where["payload->>updatedAt"]) return { data: [], error: null };
          db.rows.set(where.id!, JSON.parse(JSON.stringify(write!.payload)));
          return { data: [{ id: where.id }], error: null };
        },
      };
      return q;
    };
    return { select: (table: string) => query(table), update: (table: string, write: { payload: BrainstormSession }) => query(table, write) };
  },
}));
vi.mock("@/server/supabase/clients", () => ({
  createServiceClient: () => ({ from: (table: string) => {
    if (table !== "jobs") return { upsert: async () => ({ error: null }) };
    const where: Record<string, string> = {};
    const q = {
      select: () => q, order: () => q, limit: () => q, eq: (k: string, v: string) => { where[k] = v; return q; }, gte: (k: string, v: string) => { where.since = v; return q; },
      returns: async () => ({ error: null, data: [...db.rows.values()].map(r => r as BrainstormSession)
        .filter(s => s.state === where["payload->>state"] && String(s.goesOn) === where["payload->>goesOn"] && s.updatedAt >= where.since!).map(s => ({ id: s.id, family_id: "f" })) }),
    };
    return q;
  } }),
}));
import { superviseDiscussions } from "./away";
import { continueSession, markSeen, runRound } from "./service";

let said = 0;
const answer = (agree: boolean) => async (role: string) => ({
  model: { provider: "test", model: "test" }, costUsd: 0.05,
  // Every position is new, so the discussion does not stop for standing still.
  result: role === "brainstorm.summary" ? { verdict: "Висновок", agreed: [], disagreements: [], nextSteps: [], title: "Т", topic: "other", tags: [] }
    : { message: "Репліка", position: `${1000 + said} ${4000 + said} ${7000 + said++}`, agree, consensus: agree ? "Разом" : "", replies: ["Claude", "ChatGPT", "Gemini"].map(to => ({ to, point: "так", stance: "згоден" })) },
});
const add = (id: string, rounds: number, more: Partial<BrainstormSession> = {}) => db.rows.set(id, { ...newSession(id, "Питання", rounds, new Date().toISOString()), ...more });
const pass = (seconds = 285) => superviseDiscussions(Date.now(), Date.now() + seconds * 1000);
beforeEach(() => { db.rows.clear(); db.ask.mockReset().mockImplementation(answer(false)); });

it("goes on without the page, exactly as many rounds as allowed, and then waits for the parent", async () => {
  add("a", 3);
  expect(await pass()).toBe(3);
  expect(saved("a")).toMatchObject({ round: 3, state: "paused", awaits: true });
  expect(await pass()).toBe(0);
  expect(saved("a").round).toBe(3);
  // «Ще 5 раундів»: the parent allowed the next ones.
  db.rows.set("a", continueWith(saved("a"), "", 5, new Date().toISOString()));
  expect(saved("a").awaits).toBeUndefined();
  expect(await pass()).toBe(5);
  expect(saved("a")).toMatchObject({ round: 8, state: "paused", awaits: true });
});
it("stops earlier when the AIs agree, with a conclusion", async () => {
  db.ask.mockImplementation(answer(true));
  add("a", 10);
  await pass();
  expect(saved("a")).toMatchObject({ state: "consensus", awaits: true, summary: { verdict: "Висновок" } });
  expect(saved("a").round).toBeLessThan(5);
});
it("leaves alone paused discussions, old ones without the permission, and those forgotten for a day", async () => {
  add("paused", 5, { state: "paused" });
  add("old", 5, { goesOn: undefined });
  add("forgotten", 5, { updatedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() });
  expect(await pass()).toBe(0);
  expect(db.ask).not.toHaveBeenCalled();
});
it("does not start a round that another one holds or that has no time left", async () => {
  add("busy", 5, { busyUntil: new Date(Date.now() + 60_000).toISOString() });
  await pass();
  db.rows.clear();
  add("late", 5);
  await pass(100);
  expect(db.ask).not.toHaveBeenCalled();
});
it("never pays a third time for a round that breaks off", async () => {
  add("a", 5, { round: 1, tries: { round: 2, n: 2 } });
  await pass();
  expect(db.ask).not.toHaveBeenCalled();
  expect(saved("a")).toMatchObject({ state: "paused", awaits: true, round: 1 });
  expect(saved("a").note).toContain("двічі перервався");
});
it("counts a started round until it is saved", async () => {
  add("a", 5);
  let during: BrainstormSession | undefined;
  db.ask.mockImplementation(async (role: string) => { during ??= structuredClone(saved("a")); return answer(false)(role); });
  await runRound("f", "a");
  expect(during?.tries).toEqual({ round: 1, n: 1 });
  expect(saved("a")).toMatchObject({ round: 1, state: "running" });
  expect(saved("a").tries).toBeUndefined();
});
it("a pause pressed during a round holds, and the open page makes nothing wait", async () => {
  add("a", 5);
  db.ask.mockImplementation(async (role: string) => { if (saved("a").state === "running") db.rows.set("a", { ...saved("a"), state: "paused", updatedAt: new Date(Date.now() + 5).toISOString() }); return answer(false)(role); });
  await pass();
  expect(saved("a")).toMatchObject({ round: 1, state: "paused" });
  expect(saved("a").awaits).toBeUndefined();
  db.ask.mockImplementation(answer(false));
  add("b", 1);
  await runRound("f", "b");
  expect(saved("b")).toMatchObject({ state: "paused" });
  expect(saved("b").awaits).toBeUndefined();
});
it("stops waiting once the parent opened it, without a new version", async () => {
  add("a", 3, { state: "paused", awaits: true });
  const { updatedAt } = saved("a");
  await markSeen("f", "a");
  expect(saved("a").awaits).toBeUndefined();
  expect(saved("a").updatedAt).toBe(updatedAt);
});

it("preflight pauses before any model or lease, then persistent hypotheses allow the chosen cycles", async () => {
  add("market", 5, { question: "Який курс зробити першим?" });
  const paused = await runRound("f", "market");
  expect(paused).toMatchObject({ round: 0, state: "paused", costUsd: 0 });
  expect(paused.tries).toBeUndefined();
  expect(paused.busyUntil).toBeUndefined();
  expect(db.ask).not.toHaveBeenCalled();
  const allowed = await continueSession("f", "market", "", 3, true);
  expect(allowed).toMatchObject({ hypotheses: true, pauseAt: 3, state: "running" });
  await pass();
  expect(saved("market")).toMatchObject({ round: 3, state: "paused", hypotheses: true });
  expect(db.ask).toHaveBeenCalledTimes(9);
  await continueSession("f", "market", "Ще обговоримо", 5);
  await pass();
  expect(saved("market")).toMatchObject({ round: 8, state: "paused", hypotheses: true });
  expect(db.ask).toHaveBeenCalledTimes(24);
});
it("does not hold a later discussion round after a new course question", async () => {
  add("navigation", 3, { question: "Як покращити навігацію?" });
  await runRound("f", "navigation");
  const previous = { ...saved("navigation"), state: "paused" as const };
  db.rows.set("navigation", continueWith(previous, "А ще запропонуй тему наступного курсу", 3, new Date().toISOString()));
  await runRound("f", "navigation");
  expect(saved("navigation")).toMatchObject({ round: 2, state: "running" });
  expect(db.ask).toHaveBeenCalledTimes(6);
});
