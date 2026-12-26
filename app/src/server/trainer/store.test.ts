import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; type: string; payload: { revision: number; childId: string } & Record<string, unknown> };
const db = vi.hoisted(() => ({ rows: new Map<string, unknown>(), race: null as null | (() => void) }));

/** A tiny in-memory `jobs` table with the two guards the store relies on: a unique id and a revision filter. */
vi.mock("@/server/db/family-scope", () => ({
  forFamily: (family: string) => {
    const chain = (run: (filters: Record<string, string>) => unknown) => {
      const filters: Record<string, string> = {};
      const api = { eq: (key: string, value: string) => { filters[key] = value; return api; }, select: () => api, maybeSingle: async () => run(filters) };
      return api;
    };
    return {
      select: () => chain(f => ({ data: structuredClone(db.rows.get(`${family}/${f.id}`)) ?? null, error: null })),
      insert: async (_: string, row: Row) => {
        const race = db.race; db.race = null; race?.();
        const key = `${family}/${row.id}`;
        if (db.rows.has(key)) return { error: { code: "23505" } };
        db.rows.set(key, structuredClone(row)); return { error: null };
      },
      update: (_: string, change: Partial<Row>) => chain(f => {
        const race = db.race; db.race = null; race?.();
        const key = `${family}/${f.id}`, row = db.rows.get(key) as Row | undefined;
        if (!row || String(row.payload.revision) !== f["payload->>revision"]) return { data: null, error: null };
        db.rows.set(key, { ...row, ...structuredClone(change) }); return { data: { id: row.id }, error: null };
      }),
    };
  },
}));

import { readTrainer, recordTrainer, TIMES, UKRAINIAN } from "./store";

const today = "2027-01-11";
const batch = (n: number, key: "6x7" | "2x3" | "7x8") => ({ id: `00000000-0000-4000-8000-00000000000${n}`, answers: [{ key, correct: true, ms: 900 }], finished: true });

beforeEach(() => { db.rows.clear(); db.race = null; });

describe("trainer store", () => {
  it("keeps progress per child and per family", async () => {
    await recordTrainer(TIMES, "fam", "kid", [batch(1, "6x7")], today);
    expect((await readTrainer(TIMES, "fam", "kid")).facts["6x7"]?.box).toBe(2);
    expect((await readTrainer(TIMES, "fam", "other")).facts).toEqual({});
    expect((await readTrainer(TIMES, "fam2", "kid")).facts).toEqual({});
  });
  it("keeps the two trainers apart", async () => {
    await recordTrainer(TIMES, "fam", "kid", [batch(1, "6x7")], today);
    await recordTrainer(UKRAINIAN, "fam", "kid", [{ id: "u1", answers: [{ key: "apostrophe/п[’]ять", correct: true, ms: 900 }, { key: "gone/слово", correct: true, ms: 900 }], finished: true }], today);
    expect(Object.keys((await readTrainer(UKRAINIAN, "fam", "kid")).rules)).toEqual(["apostrophe"]);
    expect(Object.keys((await readTrainer(TIMES, "fam", "kid")).facts)).toEqual(["6x7"]);
  });
  it("tells rounds apart by the id in the batch", async () => {
    const part = (id: string, round: string, correct: boolean) => ({ id, round, finished: false, answers: [{ key: "apostrophe/п[’]ять", correct, ms: 900 }] });
    const { rules } = await recordTrainer(UKRAINIAN, "fam", "kid", [part("a", "r1", false), part("b", "r2", true)], today);
    expect(rules.apostrophe).toMatchObject({ box: 1, right: 1, wrong: 1 });
  });
  it("counts a batch sent twice once", async () => {
    const first = await recordTrainer(TIMES, "fam", "kid", [batch(1, "6x7")], today);
    expect(await recordTrainer(TIMES, "fam", "kid", [batch(1, "6x7"), batch(1, "6x7")], today)).toEqual(first);
  });
  it("keeps both answers when two devices save at once", async () => {
    await recordTrainer(TIMES, "fam", "kid", [batch(1, "6x7")], today);
    // The other device saves between our read and our write.
    db.race = () => {
      const [key, row] = [...db.rows][0] as [string, Row];
      db.rows.set(key, { ...row, payload: { ...row.payload, revision: 2, progress: { rounds: 2, facts: { ...(row.payload.progress as { facts: object }).facts, "2x3": { box: 2, due: today, right: 1, wrong: 0 } } } } });
    };
    const progress = await recordTrainer(TIMES, "fam", "kid", [batch(3, "7x8")], today);
    expect(Object.keys(progress.facts).sort()).toEqual(["2x3", "6x7", "7x8"]);
    expect(progress.rounds).toBe(3);
  });
});
