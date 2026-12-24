/** YTGC T12 (Q17, Q18, Q01): decisions through the real routes and a real database. */
import type pg from "pg";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ session: {} as Record<string, unknown>, client: null as unknown, asked: vi.fn() }));
const channelId = (kind: string) => "UC" + (kind === "kids" ? "k" : "a").repeat(22);
vi.mock("server-only", () => ({}));
vi.mock("@/lib/youtube-growth/flags", () => ({ GROWTH_FLAGS: { ui: true, read: true, imports: true, links: true, editorial: true } }));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => f.client }));
vi.mock("@/server/youtube/settings", () => ({ getYouTubeSettings: async (_f: string, kind: string) => ({ channelId: channelId(kind) }) }));
vi.mock("@/server/youtube-growth/catalog/known", () => ({ recentCatalog: async () => ({ videos: new Map([["TEST0000001", { kind: "kids", title: "Площа круга" }], ["TEST0000002", { kind: "kids", title: "Вітер" }]]), lessons: new Map() }) }));
vi.mock("@/server/youtube-growth/catalog/links", () => ({ assertOnChannel: f.asked }));

import type { Action, Plan } from "@/lib/youtube-growth/contracts";
import { GET as list, POST as create } from "@/app/api/parent/youtube-growth/[kind]/actions/route";
import { PATCH as change } from "@/app/api/parent/youtube-growth/[kind]/actions/[id]/route";
import { POST as variant } from "@/app/api/parent/youtube-growth/[kind]/actions/[id]/variants/route";
import { GET as history } from "@/app/api/parent/youtube-growth/[kind]/history/route";
import { serviceClient } from "./growth-client";
import { connect, createAuthUser, defaults } from "./helpers";

const ORIGIN = "https://app.test", V1 = "TEST0000001", V2 = "TEST0000002";
const plan: Plan = { field: "title", check: "На телефоні не видно слова «круг».", goal: "impressionsCtr", guard: "averageViewDuration", days: 14, stop: "Тривалість перегляду впала" };
const title = (text: string) => ({ field: "title", text, why: "Коротше" });
const evidence = { day: "2026-12-20", url: `https://studio.youtube.com/video/${V1}/edit`, mixed: true };
let db: pg.Client, one = "", parent = "", two = "", stranger = "";
const as = (familyId: string, appUserId: string, over = {}) => { f.session = { kind: "user", role: "parent", parentMode: "none", familyId, appUserId, ...over }; };
type Answer = { data: Action; code: string };
const body = async (res: Response): Promise<Answer> => { const b = await res.json(); return { data: b.data, code: b.error?.code }; };
const req = (method: string, data: unknown, origin = ORIGIN) => new NextRequest(`${ORIGIN}/x`, { method, body: JSON.stringify(data), headers: { origin } });
const make = async (videoId: string, key = randomUUID() as string, kind = "kids", p = plan) => body(await create(req("POST", { key, videoId, plan: p }), { params: Promise.resolve({ kind }) }));
const go = async (a: { id: string; version: number }, to: string, more = {}, kind = "kids") => body(await change(req("PATCH", { version: a.version, to, ...more }), { params: Promise.resolve({ kind, id: a.id }) }));
const write = async (a: { id: string; version: number }, slot: number, content: unknown) => body(await variant(req("POST", { version: a.version, slot, content }), { params: Promise.resolve({ kind: "kids", id: a.id }) }));
const all = async (kind = "kids") => (await (await list(new NextRequest(`${ORIGIN}/x`), { params: Promise.resolve({ kind }) })).json()).data as Action[];
const journal = async (query = "") => (await (await history(new NextRequest(`${ORIGIN}/x?${query}`), { params: Promise.resolve({ kind: "kids" }) })).json()).data;

beforeAll(async () => {
  db = connect(); await db.connect(); f.client = serviceClient(db);
  await db.query("delete from public.families");
  const p = (await db.query("select * from public.register_app_user($1, 'parent', $2)", [await createAuthUser(db, "actions.parent@example.com"), JSON.stringify(defaults)])).rows[0];
  one = p.family_id; parent = p.app_user_id;
  two = (await db.query("insert into public.families (timezone, locale) values ('UTC', 'uk') returning id")).rows[0].id;
  stranger = (await db.query("insert into public.app_users (family_id, role, auth_user_id) values ($1, 'parent', $2) returning id", [two, await createAuthUser(db, "actions.stranger@example.com")])).rows[0].id;
  as(one, parent); vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("nothing may be asked or published"); })); vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(async () => { await db.query("delete from public.families"); await db.end(); });

it("leads one decision from a draft to its end, and never without evidence (Q17)", async () => {
  const key = randomUUID(), first = await make(V1, key);
  expect(first.data).toMatchObject({ status: "draft", version: 1, title: "Площа круга", variants: [] });
  // The lost answer sent again, and a second card for the same video.
  expect((await make(V1, key)).data.id).toBe(first.data.id);
  expect((await make(V1)).code).toBe("already_open");
  expect((await go(first.data, "in_review")).code).toBe("wrong_step");
  expect((await write(first.data, 1, title("Урок 5. Круг"))).code).toBe("unsafe_text");
  let a = (await write(first.data, 1, title("Круг: площа за формулою"))).data;
  // Another tab still holds version 1.
  expect((await write(first.data, 1, title("Інша"))).code).toBe("version_conflict");
  a = (await write(a, 1, title("Площа круга за 5 хвилин"))).data;
  expect(a.variants.map(v => [v.slot, v.version])).toEqual([[1, 2], [1, 1]]);
  a = (await go(a, "in_review")).data;
  expect((await go(a, "approved", { variantId: a.variants[1]!.id })).code).toBe("version_conflict");
  a = (await go(a, "approved", { variantId: a.variants[0]!.id })).data;
  expect(a).toMatchObject({ status: "approved", chosenId: a.variants[0]!.id });
  expect((await go(a, "observed")).code).toBe("invalid_data");
  expect((await go(a, "observed", { evidence: { ...evidence, url: `https://youtu.be/${V2}` } })).code).toBe("invalid_data");
  expect((await go(a, "evaluated", { result: { verdict: "keep", note: "x", fewData: true } })).code).toBe("wrong_step");
  // Changing what was approved starts a new draft; going back is the next version.
  a = (await write(a, 1, title("Круг: площа за формулою"))).data;
  expect(a).toMatchObject({ status: "draft", chosenId: null }); expect(a.variants[0]!.version).toBe(3);
  a = (await go(a, "in_review")).data; a = (await go(a, "approved", { variantId: a.variants[0]!.id })).data;
  a = (await go(a, "observed", { evidence })).data;
  expect((await write(a, 2, title("Пізно"))).code).toBe("wrong_step");
  a = (await go(a, "evaluated", { result: { verdict: "unclear", note: "Замало показів", fewData: true } })).data;
  a = (await go(a, "closed")).data;
  expect(a).toMatchObject({ status: "closed", evidence: { mixed: true }, result: { verdict: "unclear" } });
  expect(fetch).not.toHaveBeenCalled();
  expect((await make(V1)).data.status).toBe("draft");
});
it("needs a reason to refuse and a date to put off", async () => {
  const a = (await make(V2)).data;
  expect((await go(a, "deferred", { reason: "Свята" })).code).toBe("invalid_data");
  expect((await go(a, "deferred", { reason: "Свята", dueAt: "2020-01-01" })).code).toBe("invalid_data");
  const later = (await go(a, "deferred", { reason: "Свята", dueAt: "2099-01-11" })).data;
  expect(later).toMatchObject({ status: "deferred", reason: "Свята", dueAt: "2099-01-11" });
  const back = (await go(later, "draft")).data;
  expect(back).toMatchObject({ status: "draft", reason: null, dueAt: null });
  expect((await go(back, "rejected")).code).toBe("invalid_data");
  expect((await go(back, "plan", { plan: { ...plan, days: 7 } })).data.plan.days).toBe(7);
  expect((await go(back, "rejected", { reason: "Не треба" })).code).toBe("version_conflict");
});
it("keeps families and channels apart (Q01, Q14)", async () => {
  const mine = (await all())[0]!;
  expect((await make(V1, undefined, "adult")).code).toBe("wrong_channel");
  expect(await all("adult")).toEqual([]);
  expect((await go(mine, "rejected", { reason: "x" }, "adult")).code).toBe("not_found");
  as(two, stranger); expect(await all()).toEqual([]); expect((await go(mine, "rejected", { reason: "x" })).code).toBe("not_found"); expect((await journal()).entries).toEqual([]);
  as(one, parent, { role: "child", parentMode: "active" }); expect((await make(V2)).code).toBe("forbidden"); expect((await all()).length).toBeGreaterThan(0);
  as(one, parent); expect(await body(await create(req("POST", {}, "https://evil.test"), { params: Promise.resolve({ kind: "kids" }) }))).toMatchObject({ code: "forbidden" });
});
it("tells the history in order and page by page", async () => {
  const { entries, next } = await journal(`video=${V2}`);
  expect(entries.map((e: { event: string; to: string }) => `${e.event} ${e.to}`)).toEqual(["edited draft", "step draft", "step deferred", "created draft"]);
  expect(entries[2]).toMatchObject({ from: "draft", note: "Свята" }); expect(next).toBeNull();
  const whole = (await journal()).entries;
  expect(whole.filter((e: { event: string }) => e.event === "variant").map((e: { note: string }) => e.note)).toEqual(["Круг: площа за формулою", "Площа круга за 5 хвилин", "Круг: площа за формулою"]);
  expect((await journal(`before=${whole[3].id}`)).entries[0].id).toBe(whole[4].id);
});
