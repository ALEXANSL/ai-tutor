/** Child Hub T5: the two lesson-hub tables and `server/lesson-hub/store.ts` against a real database. */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forFamily } from "@/server/db/family-scope";
import { applyPlayback, carryOver, coveredMs, type HubState } from "@/lib/lesson-hub/coverage";
import { newSlot, skip, type SlotState } from "@/lib/lesson-hub/quiz";
import { openPlayback, recordPlayback, resumePoint } from "@/server/lesson-hub/playback";
import { missionQuestion, missionStep, type Round } from "@/server/lesson-hub/practice";
import { readProgress, readRound, recordStep, updateProgress, type HubOwner, type RoundStep } from "@/server/lesson-hub/store";
import { asRole, connect, createAuthUser, defaults, errorCode } from "./helpers";

let db: pg.Client;
let child: HubOwner, parent: HubOwner, stranger: HubOwner;
let childAuth = "", parentAuth = "";
const V1 = "a".repeat(64), V2 = "b".repeat(64), Q1 = "c".repeat(64);

/** Just enough of the Supabase query builder for the store, as the service role, one statement at a time. */
let queue: Promise<unknown> = Promise.resolve();
function client(rowLimit = 1000): SupabaseClient {
  const from = (table: string) => {
    const where: [string, unknown, string][] = [];
    let verb = "select", columns = "*", order = "", row: Record<string, unknown> = {}, returning = "", single = false;
    const run = async () => {
      const keys = Object.keys(row), args: unknown[] = keys.map(k => (row[k] && typeof row[k] === "object" ? JSON.stringify(row[k]) : row[k]));
      const filter = where.map(([k, v, op]) => { args.push(v); return `${k} ${op} $${args.length}`; }).join(" and ");
      const sql = verb === "insert" ? `insert into public.${table} (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`
        : verb === "update" ? `update public.${table} set ${keys.map((k, i) => `${k} = $${i + 1}`).join(",")} where ${filter}${returning}`
        : `select ${columns} from public.${table} where ${filter}${order} limit ${rowLimit}`;
      const work = queue.then(async () => {
        await db.query("set role service_role");
        try { const { rows } = await db.query(sql, args); return { data: single ? rows[0] ?? null : rows, error: null }; }
        catch (e) { return { data: null, error: e as { code: string } }; }
        finally { await db.query("reset role"); }
      });
      queue = work;
      return work;
    };
    const api = {
      select(c: string) { if (verb === "select") columns = c; else returning = ` returning ${c}`; return api; },
      insert(list: Record<string, unknown>[]) { verb = "insert"; row = list[0]!; return api; },
      update(values: Record<string, unknown>) { verb = "update"; row = values; return api; },
      eq(k: string, v: unknown) { where.push([k, v, "="]); return api; },
      lt(k: string, v: unknown) { where.push([k, v, "<"]); return api; },
      order(k: string, o: { ascending: boolean }) { order = ` order by ${k} ${o.ascending ? "asc" : "desc"}`; return api; },
      returns: () => api,
      maybeSingle() { single = true; return api; },
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => run().then(ok, bad),
    };
    return api;
  };
  return { from } as unknown as SupabaseClient;
}
const scope = (owner: HubOwner) => forFamily(owner.familyId, client());

const segments = [{ id: "s:0", durationMs: 100_000 }];
const start = (sessionId: string): HubState => ({ playback: { sessionId, sessions: {}, segmentId: "s:0", positionMs: 0, covered: {} }, segments, clocks: {} });
const listen = (owner: HubOwner, sessionId: string, sequence: number, fromMs: number, toMs: number, version = V1) =>
  updateProgress(owner, version, current => {
    const state = current ?? start(sessionId), playback = applyPlayback(state.playback, { sessionId, sequence, segmentId: "s:0", fromMs, toMs, rate: 1 }, segments, 60_000);
    return playback === state.playback ? state : { ...state, playback };
  }, scope(owner));

const step = (over: Partial<RoundStep> = {}): RoundStep => ({ requestId: randomUUID(), slotId: "one", questionId: "q1", action: "answer", optionId: "a", ...over });
const wrong = (state: SlotState = newSlot) => ({ correct: false, state: { ...state, attempted: true, misses: state.misses + 1 } });
const answer = (owner: HubOwner, input: RoundStep) => recordStep(owner, Q1, input, wrong, scope(owner));

beforeAll(async () => {
  db = connect();
  await db.connect();
  await db.query("delete from public.families");
  parentAuth = await createAuthUser(db, "hub.parent@example.com");
  childAuth = await createAuthUser(db, "hub.child@example.com");
  const strangerAuth = await createAuthUser(db, "hub.stranger@example.com");
  const register = async (auth: string, role: string) =>
    (await db.query("select * from public.register_app_user($1, $2, $3)", [auth, role, JSON.stringify(defaults)])).rows[0] as { app_user_id: string; family_id: string };
  const p = await register(parentAuth, "parent"), c = await register(childAuth, "child");
  const deck = async (family: string) => (await db.query("insert into public.jobs (family_id, type, status, payload) values ($1, 'presentation.deck', 'done', '{}') returning id", [family])).rows[0].id as string;
  const deckId = await deck(c.family_id);
  child = { familyId: c.family_id, appUserId: c.app_user_id, deckId };
  parent = { ...child, appUserId: p.app_user_id };
  const family = (await db.query("insert into public.families (timezone, locale) values ('Europe/Kyiv', 'uk') returning id")).rows[0].id as string;
  const user = (await db.query("insert into public.app_users (auth_user_id, family_id, role) values ($1, $2, 'child') returning id", [strangerAuth, family])).rows[0].id as string;
  stranger = { familyId: family, appUserId: user, deckId: await deck(family) };
});
beforeEach(async () => { await db.query("delete from public.lesson_hub_progress"); await db.query("delete from public.lesson_hub_attempts"); });
afterAll(async () => { await db.end(); });

describe("who can see it (Q30)", () => {
  it("gives the browser nothing, neither the child's nor the parent's", async () => {
    await listen(child, "t1", 1, 0, 10_000);
    for (const who of [{ role: "anon" } as const, { role: "authenticated", sub: childAuth } as const, { role: "authenticated", sub: parentAuth } as const]) {
      await asRole(db, who, async () => {
        for (const table of ["lesson_hub_progress", "lesson_hub_attempts"]) {
          expect(await errorCode(db, `select * from public.${table}`)).toBe("42501");
          expect(await errorCode(db, `delete from public.${table}`)).toBe("42501");
        }
      });
    }
  });

  it("keeps two viewers of one family and two families apart", async () => {
    await listen(child, "t1", 1, 0, 10_000);
    await answer(child, step());
    for (const other of [parent, { ...stranger, deckId: child.deckId }, { ...child, familyId: stranger.familyId }]) {
      expect(await readProgress(other, V1, scope(other))).toEqual({ current: null, earlier: null });
      expect(await readRound(other, Q1, scope(other))).toEqual({});
    }
  });

  it("refuses to join a user or a lesson of another family", async () => {
    for (const mixed of [{ ...child, deckId: stranger.deckId }, { ...child, appUserId: stranger.appUserId }, { ...child, familyId: stranger.familyId }]) {
      await expect(listen(mixed, "t1", 1, 0, 10_000)).rejects.toThrow("23503");
      await expect(answer(mixed, step())).rejects.toThrow("23503");
    }
  });
});

describe("progress (Q06, Q35)", () => {
  it("merges two tabs that save at the same moment", async () => {
    await listen(child, "t1", 1, 0, 10_000);
    await Promise.all([listen(child, "t1", 2, 10_000, 20_000), listen(child, "t2", 1, 50_000, 60_000)]);
    const { current } = await readProgress(child, V1, scope(child));
    expect(current?.revision).toBe(3);
    expect(coveredMs(current!.state.playback.covered, segments)).toBe(30_000);
    expect(current!.state.playback.positionMs).toBe(20_000);
  });

  it("survives two first saves and writes nothing for a repeated event", async () => {
    await Promise.all([listen(child, "t1", 1, 0, 10_000), listen(child, "t2", 1, 20_000, 30_000)]);
    const before = (await readProgress(child, V1, scope(child))).current!;
    expect(coveredMs(before.state.playback.covered, segments)).toBe(20_000);
    await listen(child, "t1", 1, 0, 10_000);
    expect((await readProgress(child, V1, scope(child))).current).toEqual(before);
  });

  it("starts a new version from the earlier one and leaves the old row as it was", async () => {
    await listen(child, "t1", 1, 0, 10_000);
    const old = (await readProgress(child, V1, scope(child))).current!;
    await updateProgress(child, V2, (current, earlier) => current ?? { ...earlier!.state, playback: carryOver(earlier!.state.playback, segments, segments) }, scope(child));
    const { current, earlier } = await readProgress(child, V2, scope(child));
    expect(current).toMatchObject({ contentVersion: V2, revision: 1, state: old.state });
    expect(earlier).toEqual(old);
  });
});

describe("listening sessions (Q04, Q06, Q35)", () => {
  const ids = ["a:0", "b:0"], lengths = async () => [100, 50];
  const open = (now: number, version = V1, list = ids) => openPlayback(child, version, list, lengths, now, scope(child));
  const played = (sequence: number, fromMs: number, toMs: number, slide = 0) => ({ sequence, slide, fromMs, toMs, rate: 1 });
  const read = (version = V1) => readProgress(child, version, scope(child));
  const total = async () => { const { state } = (await read()).current!; return coveredMs(state.playback.covered, state.segments); };

  it("counts 0–40, a repeat of 20–40 and a jump to 90–100 as 50 seconds", async () => {
    const { sessionId } = await open(0);
    const send = (now: number, ...list: ReturnType<typeof played>[]) => recordPlayback(child, V1, sessionId, list, now, scope(child));
    await send(40_000, played(1, 0, 40_000));
    await send(60_000, played(2, 20_000, 40_000));
    await send(70_000, played(3, 90_000, 100_000));
    expect(await total()).toBe(50_000);
    // The same message again, much later: neither the coverage nor the clock moves.
    const before = (await read()).current;
    expect(await send(500_000, played(3, 90_000, 100_000))).toEqual({ status: "ok", revision: before!.revision, current: true });
    expect((await read()).current).toEqual(before);
    expect(resumePoint(await read(), ids)).toEqual({ slide: 1, ms: 0, seen: 1, revision: before!.revision });
  });

  it("keeps everything heard without a network and shares the real time between the pieces", async () => {
    const { sessionId } = await open(0);
    await recordPlayback(child, V1, sessionId, [played(1, 0, 10_000), played(2, 10_000, 20_000), played(3, 20_000, 30_000)], 30_000, scope(child));
    expect(await total()).toBe(30_000);
    // Thirty more seconds of audio cannot fit into one second.
    await recordPlayback(child, V1, sessionId, [played(4, 30_000, 60_000), played(5, 60_000, 90_000)], 31_000, scope(child));
    expect(await total()).toBeLessThanOrEqual(33_000);
  });

  it("does not let an old tab move the place, and refuses a session nobody opened", async () => {
    const old = await open(0), fresh = await open(5_000);
    await recordPlayback(child, V1, fresh.sessionId, [played(1, 0, 20_000)], 25_000, scope(child));
    expect(await recordPlayback(child, V1, old.sessionId, [played(1, 50_000, 60_000)], 30_000, scope(child))).toMatchObject({ status: "ok", current: false });
    expect((await read()).current!.state.playback.positionMs).toBe(20_000);
    expect(await total()).toBe(30_000);
    expect(await recordPlayback(child, V1, randomUUID(), [played(1, 0, 10_000)], 40_000, scope(child))).toEqual({ status: "unknown" });
    expect(await recordPlayback(parent, V1, fresh.sessionId, [played(2, 0, 10_000)], 40_000, scope(parent))).toEqual({ status: "unknown" });
  });

  it("continues on the unchanged slide after the lesson was published again", async () => {
    const { sessionId } = await open(0);
    await recordPlayback(child, V1, sessionId, [played(1, 0, 20_000, 1)], 20_000, scope(child));
    const list = ["new:0", "a:0", "b:0"];
    expect(resumePoint(await read(V2), list)).toEqual({ slide: 2, ms: 20_000, seen: 3, revision: 0 });
    await openPlayback(child, V2, list, async () => [10, 100, 50], 30_000, scope(child));
    const { current } = await read(V2);
    expect(current!.state.playback).toMatchObject({ segmentId: "b:0", positionMs: 20_000 });
    expect(coveredMs(current!.state.playback.covered, current!.state.segments)).toBe(20_000);
  });
});

describe("practice steps", () => {
  it("counts a repeated request once, also when both arrive together", async () => {
    const input = step();
    const results = await Promise.all([answer(child, input), answer(child, input)]);
    expect(results.map(r => r.status === "ok" && r.replayed).sort()).toEqual([false, true]);
    expect((await answer(child, input))).toMatchObject({ status: "ok", replayed: true, step: { correct: false, state: { misses: 1 } } });
    expect((await readRound(child, Q1, scope(child))).one?.misses).toBe(1);
    expect(await answer(child, { ...input, optionId: "b" })).toEqual({ status: "request_reused" });
    expect(await recordStep(child, V2, input, wrong, scope(child))).toEqual({ status: "request_reused" });
  });

  it("puts simultaneous steps in order without losing one", async () => {
    await Promise.all([answer(child, step()), answer(child, step()), answer(child, step({ slotId: "two" }))]);
    const round = await readRound(child, Q1, scope(child));
    expect([round.one?.misses, round.two?.misses]).toEqual([2, 1]);
    const { rows } = await db.query("select seq from public.lesson_hub_attempts order by seq");
    expect(rows.map(r => r.seq)).toEqual([1, 2, 3]);
  });

  it("remembers every slot when the log is longer than one response", async () => {
    await answer(child, step({ slotId: "two" }));
    for (let i = 0; i < 6; i++) await answer(child, step());
    const short = forFamily(child.familyId, client(2));
    const round = await readRound(child, Q1, short);
    expect([round.one?.misses, round.two?.misses]).toEqual([6, 1]);
    expect(await recordStep(child, Q1, step({ slotId: "two" }), wrong, short)).toMatchObject({ step: { seq: 8, state: { misses: 2 } } });
  });

  it("answers a twin request with the saved step when the rules would now refuse it", async () => {
    const input = step();
    // The twin is saved after the first look-up and before the rules are asked.
    let twin = true;
    const db1 = scope(child);
    const racing = { ...db1, select: (table: string, columns: string) => {
      const query = db1.select(table, columns);
      if (!twin) return query;
      twin = false;
      return { eq: () => ({ eq: () => ({ maybeSingle: async () => { await answer(child, input); return { data: null, error: null }; } }) }) };
    } } as unknown as typeof db1;
    expect(await recordStep(child, Q1, input, state => (state ? null : wrong()), racing)).toMatchObject({ status: "ok", replayed: true, step: { state: { misses: 1 } } });
  });

  it("keeps a skip without an answer, refuses what the rules refuse and never rewrites a step", async () => {
    const bare: RoundStep = { requestId: randomUUID(), slotId: "one", questionId: "q1", action: "skip" };
    expect(await recordStep(child, Q1, bare, state => ({ state: skip(state ?? newSlot) }), scope(child))).toMatchObject({ status: "ok", step: { correct: null } });
    expect(await recordStep(child, Q1, bare, () => null, scope(child))).toMatchObject({ replayed: true });
    expect(await recordStep(child, Q1, step(), () => null, scope(child))).toEqual({ status: "refused" });
    await db.query("begin"); await db.query("set local role service_role");
    expect(await errorCode(db, "update public.lesson_hub_attempts set correct = true")).toBe("42501");
    await db.query("rollback");
    // The questions changed: another round starts empty.
    expect(await readRound(child, V2, scope(child))).toEqual({});
  });
});

describe("the mission (T8)", () => {
  const view = (id: string) => ({ id, displayMd: id, narration: "", maxPoints: 1, options: ["a", "b", "c"].map(o => ({ id: o, displayMd: o })) });
  const round: Round = { quizRevision: Q1, slots: ["q1", "q2"].map(id => ({ slotId: id, question: { questionId: id, options: view(id).options, view: view(id) } })),
    keys: new Map(["q1", "q2"].map(id => [id, { correctOptionId: "a", hint: `hint ${id}`, wrong: { b: `why ${id}` }, solution: `solution ${id}` }])) };
  type Act = { action: "answer"; optionId: string } | { action: "skip" | "reveal" };
  const act = async (slotId: string, what: Act, requestId: string = randomUUID(), owner = child) =>
    (await missionStep(owner, round, { deckId: owner.deckId, quizRevision: Q1, requestId, slotId, questionId: slotId, ...what }, scope(owner))).reply;
  const look = (slotId?: string, owner = child) => missionQuestion(owner, round, slotId, scope(owner));

  it("sends one question and no solution before it was asked for", async () => {
    const first = await look();
    expect(first).toEqual({ status: "ok", slots: [{ slotId: "q1", status: "new" }, { slotId: "q2", status: "new" }], question: { slotId: "q1", question: view("q1") } });
    const miss = await act("q1", { action: "answer", optionId: "b" });
    expect(miss).toEqual({ status: "ok", slot: { slotId: "q1", status: "open" }, correct: false, offerReview: false, hint: "why q1" });
    for (const reply of [first, miss, await look()]) expect(JSON.stringify(reply)).not.toContain("solution");
  });

  it("counts an answer from two tabs once and gives both the same reply (Q09)", async () => {
    await act("q1", { action: "answer", optionId: "b" });
    const id = randomUUID();
    const [one, two] = await Promise.all([act("q1", { action: "answer", optionId: "a" }, id), act("q1", { action: "answer", optionId: "a" }, id)]);
    expect(one).toEqual(two);
    expect(one).toMatchObject({ correct: true, slot: { status: "mastered" }, solution: { optionId: "a", explanation: "solution q1" } });
    const { rows } = await db.query("select 1 from public.lesson_hub_attempts");
    expect(rows).toHaveLength(2);
    // A later mistake takes nothing away.
    expect(await act("q1", { action: "answer", optionId: "c" })).toMatchObject({ correct: false, hint: "hint q1", slot: { status: "mastered" } });
  });

  it("keeps a skipped question for later without calling it a try (Q08)", async () => {
    expect(await act("q1", { action: "skip" })).toEqual({ status: "ok", slot: { slotId: "q1", status: "skipped" }, correct: null, offerReview: false });
    expect((await readRound(child, Q1, scope(child))).q1).toMatchObject({ attempted: false, misses: 0 });
    expect(await look()).toMatchObject({ question: { slotId: "q1" } });
    expect(await act("q1", { action: "answer", optionId: "a" })).toMatchObject({ slot: { status: "mastered" } });
  });

  it("does not credit an answer that was shown (Q10)", async () => {
    await act("q1", { action: "answer", optionId: "b" });
    expect(await act("q1", { action: "answer", optionId: "c" })).toMatchObject({ offerReview: true });
    // Still offered after a reload or on another device.
    expect(await look("q1")).toMatchObject({ question: { hint: "hint q1", offerReview: true } });
    expect(await act("q1", { action: "reveal" })).toMatchObject({ slot: { status: "review" }, solution: { optionId: "a" } });
    expect(await act("q1", { action: "answer", optionId: "a" })).toMatchObject({ correct: true, slot: { status: "review" } });
    expect(await look()).toMatchObject({ question: { slotId: "q2" } });
    expect(await look("q1")).toMatchObject({ question: { solution: { optionId: "a" } } });
  });

  it("refuses a foreign slot, question or option and shows nobody else's round (Q30)", async () => {
    await act("q1", { action: "answer", optionId: "a" });
    expect(await look("q9")).toEqual({ status: "changed" });
    expect(await act("q9", { action: "skip" })).toEqual({ status: "changed" });
    expect(await act("q2", { action: "answer", optionId: "zzz" })).toMatchObject({ status: "error" });
    const mixed = await missionStep(child, round, { deckId: child.deckId, quizRevision: Q1, requestId: randomUUID(), slotId: "q2", questionId: "q1", action: "reveal" }, scope(child));
    expect(mixed.reply).toMatchObject({ status: "error" });
    expect(await look(undefined, parent)).toMatchObject({ question: { slotId: "q1" }, slots: [{ status: "new" }, { status: "new" }] });
  });
});
