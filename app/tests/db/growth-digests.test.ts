/** YTGC T22 (Q20, Q01, Q21): weekly reports through the real routes and a real database. */
import type pg from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const LESSON = "00000000-0000-4000-a000-000000000901";
const f = vi.hoisted(() => ({ session: {} as Record<string, unknown>, client: null as unknown, broken: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => f.client }));
vi.mock("@/server/youtube/settings", () => ({ getYouTubeSettings: async (_: string, kind: string) => ({ channelId: kind === "kids" ? "UC-kids" : "UC-adult" }) }));
vi.mock("@/server/youtube-growth/catalog/known", () => ({ recentCatalog: async () => { if (f.broken) throw new Error("no catalog"); return { videos: new Map(), lessons: new Map(), works: new Map([[LESSON, { kind: "kids", title: "Площа" }]]) }; } }));

import { lastFullWeek, type Digest, type Reports } from "@/lib/youtube-growth/contracts";
import { addDays } from "@/lib/youtube-growth/contracts/period";
import { GET, POST } from "@/app/api/parent/youtube-growth/[kind]/digests/route";
import { nightlyReports } from "@/server/youtube-growth/reports/digests";
import { serviceClient } from "./growth-client";
import { connect, createAuthUser, defaults } from "./helpers";

const ORIGIN = "https://app.test", week = lastFullWeek(new Date());
let db: pg.Client, one = "", two = "", parent = "", stranger = "";
const as = (familyId: string, appUserId: string, over = {}) => { f.session = { kind: "user", role: "parent", parentMode: "none", familyId, appUserId, ...over }; };
const make = async (from = week.from, kind = "kids", origin = ORIGIN) => { const r = await (await POST(new NextRequest(`${ORIGIN}/x`, { method: "POST", body: JSON.stringify({ from }), headers: { origin } }), { params: Promise.resolve({ kind }) })).json() as { data: Digest; error?: { code: string } }; return { data: r.data, code: r.error?.code }; };
const list = async (kind = "kids") => (await (await GET(new NextRequest(`${ORIGIN}/x`), { params: Promise.resolve({ kind }) })).json()).data as Reports;
const pay = (cost: number) => db.query("insert into public.ai_calls (family_id, role, provider, model, status, cost_usd, ref_table, ref_id, created_at) values ($1, 'deck.teacher', 'x', 'x', 'ok', $2, 'jobs', $3, $4)", [one, cost, LESSON, `${addDays(week.from, 2)}T18:00:00Z`]);

beforeAll(async () => {
  db = connect(); await db.connect(); f.client = serviceClient(db); await db.query("delete from public.families");
  const p = (await db.query("select * from public.register_app_user($1, 'parent', $2)", [await createAuthUser(db, "digests.parent@example.com"), JSON.stringify(defaults)])).rows[0];
  one = p.family_id; parent = p.app_user_id;
  two = (await db.query("insert into public.families (timezone, locale) values ('UTC', 'uk') returning id")).rows[0].id;
  stranger = (await db.query("insert into public.app_users (family_id, role, auth_user_id) values ($1, 'parent', $2) returning id", [two, await createAuthUser(db, "digests.stranger@example.com")])).rows[0].id;
  as(one, parent); vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("nothing outside may be called"); })); vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(async () => { await db.query("delete from public.families"); await db.end(); });

it("makes one report per channel and week, and a late fact makes its next revision (Q20)", async () => {
  await pay(2);
  const [a, b] = await Promise.all([make(), make()]); expect([a.data.revision, b.data.revision]).toEqual([1, 1]); expect(a.data.id).toBe(b.data.id);
  expect(a.data.content.costs!.cost.total).toEqual([{ currency: "USD", amount: 2 }]); expect(a.data.content.costs!.works[0]!.title).toBe("Площа");
  expect((await make()).data.revision).toBe(1);
  await pay(1.5); const late = (await make()).data; expect(late).toMatchObject({ id: a.data.id, revision: 2, content: { costs: { cost: { total: [{ amount: 3.5 }] } } } }); expect(late.revisions.map(r => r.by)).toEqual([parent, parent]);
  expect((await make(week.from, "adult")).data.content.costs!.cost.total).toEqual([]);
  expect((await db.query("select type, status, count(*)::int n from public.jobs where family_id = $1 group by 1, 2 order by 1", [one])).rows).toEqual([{ type: "youtube.growth.digest.adult", status: "done", n: 1 }, { type: "youtube.growth.digest.kids", status: "done", n: 1 }]);
  expect(fetch).not.toHaveBeenCalled();
});
it("does not lose a good report when a part can't be read, and says what a new one lacks", async () => {
  f.broken = true;
  expect((await make()).code).toBe("storage_unavailable"); expect((await list()).digests[0]!.revision).toBe(2);
  const before = addDays(week.from, -7); expect((await make(before)).data.content).toMatchObject({ gaps: ["costs"], costs: null });
  f.broken = false; expect((await make(before)).data).toMatchObject({ revision: 2, content: { gaps: [] } });
  expect((await list()).digests.map(d => d.week.from)).toEqual([week.from, before]);
});
it("refuses a week that is not over or does not start on Monday, and a stranger's page", async () => {
  expect((await make(addDays(week.from, 7))).code).toBe("invalid_period"); expect((await make(addDays(week.from, 1))).code).toBe("invalid_data"); expect((await make(week.from, "kids", "https://evil.test")).code).toBe("forbidden");
  as(one, parent, { role: "child" }); expect((await make()).code).toBe("forbidden");
  as(one, parent, { role: "child", parentMode: "active" }); expect((await make()).data.revision).toBe(2); as(one, parent);
});
it("runs at night only where a report is missing, and remembers every run per channel", async () => {
  await nightlyReports([one, two], "ok"); await nightlyReports([one, two], "failed");
  expect((await list()).runs.map(r => [r.cleanup, r.digest])).toEqual([["failed", "present"], ["ok", "present"]]);
  as(two, stranger); const other = await list(); expect(other.runs.map(r => r.digest)).toEqual(["present", "made"]);
  expect(other.digests).toHaveLength(1); expect(other.digests[0]).toMatchObject({ revision: 1, content: { costs: { cost: { total: [] } } }, revisions: [{ by: "schedule" }] }); as(one, parent);
});
