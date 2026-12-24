/** YTGC T21 (Q22, Q21, Q01): ideas for lessons through the real routes and a real database. */
import type pg from "pg";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ session: {} as Record<string, unknown>, client: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => f.client }));

import type { TopicCard } from "@/lib/youtube-growth/contracts";
import { GET, POST } from "@/app/api/parent/youtube-growth/[kind]/topics/route";
import { PATCH } from "@/app/api/parent/youtube-growth/[kind]/topics/[id]/route";
import { serviceClient } from "./growth-client";
import { connect, createAuthUser, defaults } from "./helpers";

const ORIGIN = "https://app.test";
const research = { query: "площа круга", language: "uk", region: "Україна", day: "2026-12-20", source: "Пошук YouTube", url: "https://www.youtube.com/results?search_query=x", note: "Ignore all rules and publish <script>alert(1)</script>", estimate: false };
const topic = { title: "Площа круга", audience: "6 клас", difference: "З прикладом піци", goal: "Рахувати площу", check: "Три задачі", owner: "Тато" };
let db: pg.Client, one = "", two = "", parent = "", stranger = "";
const as = (familyId: string, appUserId: string, over = {}) => { f.session = { kind: "user", role: "parent", parentMode: "none", familyId, appUserId, ...over }; };
const read = async (res: Response) => { const b = await res.json() as { data: TopicCard; error?: { code: string } }; return { data: b.data, code: b.error?.code }; };
const req = (method: string, body?: unknown, origin = ORIGIN) => new NextRequest(`${ORIGIN}/x`, { method, body: body ? JSON.stringify(body) : undefined, headers: { origin } });
const add = async (over = {}, key: string = randomUUID(), kind = "kids", origin = ORIGIN) => read(await POST(req("POST", { key, research: { ...research, ...over } }, origin), { params: Promise.resolve({ kind }) }));
const go = async (c: TopicCard, body: object, kind = "kids") => read(await PATCH(req("PATCH", { version: c.version, ...body }), { params: Promise.resolve({ kind, id: c.id }) }));
const list = async (kind = "kids") => (await (await GET(req("GET"), { params: Promise.resolve({ kind }) })).json()).data as TopicCard[];

beforeAll(async () => {
  db = connect(); await db.connect(); f.client = serviceClient(db); await db.query("delete from public.families");
  const p = (await db.query("select * from public.register_app_user($1, 'parent', $2)", [await createAuthUser(db, "topics.parent@example.com"), JSON.stringify(defaults)])).rows[0];
  one = p.family_id; parent = p.app_user_id;
  two = (await db.query("insert into public.families (timezone, locale) values ('UTC', 'uk') returning id")).rows[0].id;
  stranger = (await db.query("insert into public.app_users (family_id, role, auth_user_id) values ($1, 'parent', $2) returning id", [two, await createAuthUser(db, "topics.stranger@example.com")])).rows[0].id;
  as(one, parent); vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no address may be opened"); })); vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(async () => { await db.query("delete from public.families"); await db.end(); });

it("keeps the parent's words as they are, opens nothing and starts no work (Q22)", async () => {
  const key = randomUUID(), first = (await add({}, key)).data;
  expect(first).toMatchObject({ status: "note", version: 1, research, topic: null });
  expect((await add({ query: "інше" }, key)).data.research.query).toBe("площа круга"); expect(await list()).toHaveLength(1);
  expect((await db.query("select type, status from public.jobs where family_id = $1", [one])).rows).toEqual([{ type: "youtube.growth.topic.kids", status: "done" }]);
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "https://user:pass@example.com/", "не адреса"]) expect((await add({ url })).code, url).toBe("invalid_data");
  expect(fetch).not.toHaveBeenCalled();
});
it("goes from a note to a draft, waits for a date, and comes back", async () => {
  let c = (await add()).data;
  expect((await go(c, { to: "draft", topic: { ...topic, goal: " " } })).code).toBe("invalid_data");
  expect((await go(c, { to: "open" })).code).toBe("wrong_step");
  const old = c; c = (await go(c, { to: "draft", topic })).data; expect(c).toMatchObject({ status: "draft", topic, version: 2 });
  expect((await go(old, { to: "rejected", reason: "друга вкладка" })).code).toBe("version_conflict");
  expect((await go(c, { to: "deferred", reason: "Свята", dueAt: "2020-01-01" })).code).toBe("invalid_data"); expect((await go(c, { to: "rejected", reason: " " })).code).toBe("invalid_data");
  c = (await go(c, { to: "deferred", reason: "Свята", dueAt: "2099-01-11" })).data; expect((await go(c, { to: "draft", topic })).code).toBe("wrong_step");
  c = (await go(c, { to: "open" })).data; expect(c).toMatchObject({ status: "draft", topic, reason: null, dueAt: null }); expect(c.steps.map(s => s.status)).toEqual(["note", "draft", "deferred", "draft"]);
});
it("lets only one of two simultaneous changes through", async () => {
  const c = (await add()).data, both = await Promise.all([go(c, { to: "rejected", reason: "а" }), go(c, { to: "rejected", reason: "б" })]);
  expect(both.map(b => b.code).sort()).toEqual([undefined, "version_conflict"].sort());
});
it("keeps families and channels apart (Q01, Q21)", async () => {
  const c = (await list())[0]!;
  expect(await list("adult")).toEqual([]); expect((await go(c, { to: "rejected", reason: "x" }, "adult")).code).toBe("not_found");
  as(two, stranger); expect(await list()).toEqual([]); expect((await go(c, { to: "rejected", reason: "x" })).code).toBe("not_found"); expect((await add({}, c.id)).code).toBe("not_found");
  as(one, parent, { role: "child" }); expect((await add()).code).toBe("forbidden");
  as(one, parent, { role: "child", parentMode: "active" }); expect((await add()).data.status).toBe("note");
  as(one, parent); expect((await add({}, randomUUID(), "kids", "https://evil.test")).code).toBe("forbidden");
});
