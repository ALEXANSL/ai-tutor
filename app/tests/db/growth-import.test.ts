/** YTGC T7 (Q01, Q04, Q05, Q06, Q07): files in, one visible version out, through the real routes and a real database. */
import type pg from "pg";
import { NextRequest } from "next/server";
import { zipSync, strToU8 } from "fflate";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ session: {} as Record<string, unknown>, client: null as unknown, known: new Map<string, { kind: string }>() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/youtube-growth/flags", () => ({ GROWTH_FLAGS: { ui: true, read: true, imports: true } }));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => f.client }));
vi.mock("@/server/youtube/settings", () => ({ getYouTubeSettings: async (_f: string, kind: string) => ({ channelId: "UC" + (kind === "kids" ? "k" : "a").repeat(22) }) }));
vi.mock("@/server/youtube-growth/catalog/known", () => ({ knownVideos: async () => f.known }));

import type { ImportPreview } from "@/lib/youtube-growth/contracts";
import { GET as list } from "@/app/api/parent/youtube-growth/[kind]/imports/route";
import { GET as read } from "@/app/api/parent/youtube-growth/[kind]/imports/[id]/route";
import { POST as commit } from "@/app/api/parent/youtube-growth/[kind]/imports/commit/route";
import { POST as preview } from "@/app/api/parent/youtube-growth/[kind]/imports/preview/route";
import { serviceClient } from "./growth-client";
import { connect, createAuthUser, defaults } from "./helpers";

const V1 = "TEST0000001", V2 = "TEST0000002", ORIGIN = "https://app.test";
const table = (views = 20) => `\uFEFFContent,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Thumbnail impressions,Thumbnail click-through rate (%)
Total,,,,31,1.5,3,2000,0.80
${V1},"Тема, частина 1","Dec 1, 2026",600,${views},1.0,1,1200,0.50
${V2},Тема 2,"Dec 2, 2026",300,10,0.5,,800,1.25
`;
const CHART = `Date,Content,Video title,Video publish time,Duration,Views\n2026-12-03,${V1},"Тема, частина 1","Dec 1, 2026",600,12\n`, DAYS = "Date,Views\n2026-12-03,15\n2026-12-04,16\n";
const NAME = "Content 2026-12-03_2026-12-04.zip";
const zip = (entries: Record<string, string>, mtime = "2026-12-05T00:00:00") => new File([zipSync(Object.fromEntries(Object.entries(entries).map(([n, t]) => [n, strToU8(t)])), { mtime }) as BlobPart], NAME);
const sample = (views?: number, mtime?: string) => zip({ "Table data.csv": table(views), "Chart data.csv": CHART, "Totals.csv": DAYS }, mtime);

let db: pg.Client, one = "", parent = "", two = "", stranger = "", cookie = "";
const fail = { insertInto: "" };
const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
async function send(files: File[], fields: Record<string, string> = {}, kind = "kids", origin = ORIGIN) {
  const form = new FormData();
  for (const file of files) form.append("file", file);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const res = await preview(new NextRequest(`${ORIGIN}/x`, { method: "POST", body: form, headers: { origin, ...(cookie ? { cookie: `youtube_growth_import=${cookie}` } : {}) } }), params({ kind }));
  cookie = res.cookies.get("youtube_growth_import")?.value ?? cookie;
  const body = await res.json() as { data: ImportPreview; error?: { code: string } };
  return { status: res.status, code: body.error?.code, data: body.data };
}
async function ready(files: File[], fields?: Record<string, string>, kind?: string) {
  const { data } = await send(files, fields, kind);
  if (data?.state !== "ready") throw new Error(JSON.stringify([data ?? null, vi.mocked(console.error).mock.calls]));
  return data;
}
async function confirm(p: { batchId: string; expected: number }, kind = "kids", as = cookie) {
  const res = await commit(new NextRequest(`${ORIGIN}/x`, { method: "POST", body: JSON.stringify({ batchId: p.batchId, expected: p.expected }), headers: { origin: ORIGIN, cookie: `youtube_growth_import=${as}` } }), params({ kind }));
  const body = await res.json() as { data?: { result: string; revision: number }; error?: { code: string } };
  return body.data ? `${body.data.result} ${body.data.revision}` : body.error!.code;
}
const visible = async (kind = "kids") => (await (await list(new NextRequest(`${ORIGIN}/x`), params({ kind }))).json()).data as { id: string; revision: number }[];
const open = async (id: string, kind = "kids") => { const res = await read(new NextRequest(`${ORIGIN}/x`), params({ kind, id })); return { status: res.status, body: await res.json() }; };
const as = (familyId: string, appUserId: string, over = {}) => { f.session = { kind: "user", role: "parent", parentMode: "none", familyId, appUserId, ...over }; };

beforeAll(async () => {
  db = connect(); await db.connect();
  f.client = serviceClient(db, fail);
  await db.query("delete from public.families");
  const p = (await db.query("select * from public.register_app_user($1, 'parent', $2)", [await createAuthUser(db, "import.parent@example.com"), JSON.stringify(defaults)])).rows[0];
  one = p.family_id; parent = p.app_user_id;
  two = (await db.query("insert into public.families (timezone, locale) values ('UTC', 'uk') returning id")).rows[0].id;
  stranger = (await db.query("insert into public.app_users (family_id, role, auth_user_id) values ($1, 'parent', $2) returning id", [two, await createAuthUser(db, "import.stranger@example.com")])).rows[0].id;
});
afterAll(async () => { await db.query("delete from public.families"); await db.end(); });
beforeEach(async () => {
  fail.insertInto = ""; cookie = ""; f.known = new Map([[V1, { kind: "kids" }], [V2, { kind: "kids" }]]);
  as(one, parent); vi.spyOn(console, "error").mockImplementation(() => undefined);
  await db.query("delete from public.growth_batches");
});

it("shows the sample before and after storing it, level by level (Q04)", async () => {
  const p = await ready([sample()]);
  expect(p).toMatchObject({ complete: true, expected: 0, period: { from: "2026-12-03", to: "2026-12-04" }, summary: { views: { total: 31, videos: 30, days: 31 }, videos: 2, knownVideos: 2, lastDay: "2026-12-04" } });
  expect(await visible()).toEqual([]);
  expect(await confirm(p)).toBe("committed 1");
  const { body } = await open((await visible())[0]!.id);
  const views = Object.fromEntries(body.data.reports.map((r: { profile: string; rows: { cells: { value: number }[] }[] }) => [r.profile, r.rows.map(x => x.cells[0]!.value)]));
  expect(views).toEqual({ studio_total: [31], studio_videos: [20, 10], studio_chart: [12], studio_days: [15, 16] });
  expect(body.data.titles[V1]).toBe("Тема, частина 1");
});
it("does nothing on the same files again and refuses them for the other channel (Q05)", async () => {
  await confirm(await ready([sample()]));
  expect((await send([sample(20, "2026-12-09T00:00:00")])).data).toMatchObject({ state: "unchanged", revision: 1 });
  expect((await send([sample()], {}, "adult")).code).toBe("wrong_channel");
  f.known = new Map();
  expect((await send([sample()], { manualMatch: "1" }, "adult")).code).toBe("wrong_channel");
  // Another family learns nothing about it.
  as(two, stranger);
  expect((await send([sample()], { manualMatch: "1" }, "adult")).data).toMatchObject({ state: "ready", expected: 0 });
  expect(await visible()).toEqual([]);
});
it("keeps the old version until the new one is confirmed, and says what changed (Q06)", async () => {
  await confirm(await ready([sample()]));
  const first = (await visible())[0]!;
  fail.insertInto = "growth_facts";
  expect(await send([sample(21)])).toMatchObject({ status: 503, code: "storage_unavailable" });
  expect(await visible()).toEqual([expect.objectContaining(first)]);
  fail.insertInto = "";
  const a = await ready([sample(21)]), b = await ready([sample(22)]);
  expect(a).toMatchObject({ expected: 1, changes: [{ profile: "studio_videos", added: 0, removed: 0, changed: 1 }] });
  expect(await confirm(a)).toBe("committed 2"); expect(await confirm(a)).toBe("committed 2");
  expect(await confirm(b)).toBe("version_conflict");
  expect(await visible()).toHaveLength(1); expect((await open(first.id)).status).toBe(404);
});
it("asks for dates and for the channel when the files don't show them", async () => {
  f.known = new Map();
  const plain = [new File([table()], "Table data.csv"), new File([DAYS], "Totals.csv")];
  expect((await send(plain)).data).toMatchObject({ state: "question", needs: ["period", "channel"], suggested: { from: "2026-12-03", to: "2026-12-04" }, summary: { unknownVideos: [{ videoId: V1 }, { videoId: V2 }] } });
  expect((await send(plain, { from: "2026-12-04", to: "2026-12-04", manualMatch: "1" })).data).toMatchObject({ state: "question", needs: ["period"] });
  expect(await ready(plain, { from: "2026-12-01", to: "2026-12-06", manualMatch: "1" })).toMatchObject({ manualMatch: true, complete: false, coverage: { from: "2026-12-03", to: "2026-12-04" } });
  expect((await send(plain, { from: "2026-12-06", to: "2026-12-01" })).code).toBe("invalid_period");
});
it("refuses unsafe archives and stores nothing (Q07)", async () => {
  const codes = async (...files: File[]) => { const { data, code } = await send(files); return code ?? (data.state === "rejected" ? data.problems.map(p => p.code) : data.state); };
  expect(await codes(zip({ "../Table data.csv": table() }))).toEqual(["bad_zip"]);
  expect(await codes(zip(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`${i}.csv`, DAYS]))))).toEqual(["bad_zip"]);
  expect(await codes(zip({ "Table data.csv": "Date,Views\n" + "0".repeat(81 * 1024 * 1024) }))).toEqual(["bad_zip"]);
  expect(await codes(new File([zipSync({ "in.csv": zipSync({ "a.csv": strToU8(DAYS) }) }) as BlobPart], NAME))).toEqual(["not_csv"]);
  expect(await codes(new File([new Uint8Array([0x44, 0xff, 0xfe])], "a.csv"))).toEqual(["bad_text"]);
  expect(await codes(new File([new Uint8Array(4 * 1024 * 1024 + 1)], "a.csv"))).toBe("too_large");
  expect((await db.query("select count(*)::int n from public.growth_batches")).rows[0].n).toBe(0);
});
it("lets in only the parent, from this browser and this site (Q01)", async () => {
  const p = await ready([sample()]);
  expect(await confirm(p, "kids", "x".repeat(43))).toBe("not_found");
  expect(await confirm(p, "adult")).toBe("not_found");
  as(two, stranger); expect(await confirm(p)).toBe("not_found");
  expect((await send([sample()], {}, "kids", "https://evil.test")).code).toBe("forbidden");
  as(one, parent, { role: "child", parentMode: "active" }); expect((await send([sample()])).code).toBe("forbidden");
  as(one, parent, { role: "child" }); expect((await open(p.batchId)).status).toBe(403);
  f.session = { kind: "anonymous" }; expect((await send([sample()])).code).toBe("signed_out");
});
