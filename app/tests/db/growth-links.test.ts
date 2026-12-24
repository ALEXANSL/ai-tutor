/** YTGC T8 (Q14, Q01): what a video was made from, through the real route and a real database. */
import type pg from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ session: {} as Record<string, unknown>, client: null as unknown, catalog: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/youtube-growth/flags", () => ({ GROWTH_FLAGS: { ui: true, read: true, imports: true, links: true } }));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: () => f.client }));
vi.mock("@/server/youtube-growth/auth/connection", () => ({ openConnection: async (_f: string, kind: string) => ({ channel: { kind, channelId: channelId(kind) }, version: "v", accessToken: "ACCESS" }) }));
vi.mock("@/server/youtube-growth/catalog/known", () => ({ readCatalog: async () => f.catalog, recentCatalog: async () => f.catalog }));

import { GET, PUT } from "@/app/api/parent/youtube-growth/[kind]/videos/[id]/link/route";
import { linksFor } from "@/server/youtube-growth/catalog/links";
import { serviceClient } from "./growth-client";
import { connect, createAuthUser, defaults } from "./helpers";

const channelId = (kind: string) => "UC" + (kind === "kids" ? "k" : "a").repeat(22), ORIGIN = "https://app.test";
const OWN = "TEST0000001", LOOSE = "TEST0000002", LOOSE2 = "TEST0000003", FOREIGN = "TEST0000009";
let db: pg.Client, family = "", parent = "", kidsLesson = "", adultModule = "";
const as = (over = {}) => { f.session = { kind: "user", role: "parent", parentMode: "none", familyId: family, appUserId: parent, ...over }; };
const ctx = (id: string, kind = "kids") => ({ params: Promise.resolve({ kind, id }) });
const get = async (id = LOOSE, kind = "kids") => (await GET(new NextRequest(`${ORIGIN}/x`), ctx(id, kind))).json();
const put = async (version: number, target: unknown, id = LOOSE, kind = "kids", origin = ORIGIN) => (await PUT(new NextRequest(`${ORIGIN}/x`, { method: "PUT", body: JSON.stringify({ version, target }), headers: { origin } }), ctx(id, kind))).json();

beforeAll(async () => {
  db = connect(); await db.connect(); f.client = serviceClient(db);
  await db.query("delete from public.families");
  const p = (await db.query("select * from public.register_app_user($1, 'parent', $2)", [await createAuthUser(db, "links.parent@example.com"), JSON.stringify(defaults)])).rows[0];
  family = p.family_id; parent = p.app_user_id;
  const deck = async () => (await db.query("insert into public.jobs (family_id, type, status, payload) values ($1,'presentation.deck','done','{}') returning id", [family])).rows[0].id as string;
  kidsLesson = await deck(); adultModule = await deck();
  const lesson = { kind: "kids", type: "lesson", jobId: kidsLesson, title: "Піраміди", group: "Історія", language: "uk" }, module = { kind: "adult", type: "course_module", jobId: adultModule, title: "Module 1", group: "ChatGPT", language: "en" };
  f.catalog = { lessons: new Map([[kidsLesson, lesson], [adultModule, module]]), videos: new Map([[OWN, { ...lesson, videoId: OWN, format: "long" }]]) };
  vi.stubGlobal("fetch", async (url: string) => { const id = new URL(url).searchParams.get("id"); return Response.json({ items: [{ snippet: { channelId: id === FOREIGN ? "UC" + "z".repeat(22) : channelId("kids") } }] }); });
  vi.spyOn(console, "error").mockImplementation(() => undefined); as();
});
afterAll(async () => { await db.query("delete from public.families"); await db.end(); });

it("links, refuses an old version, takes away and puts back, and keeps the journal", async () => {
  expect((await get()).data).toMatchObject({ link: null, version: 0, lessons: [{ id: kidsLesson, group: "Історія" }] });
  const target = { lessonId: kidsLesson, short: true };
  expect((await put(0, target)).data).toMatchObject({ version: 1, link: { type: "short", lessonTitle: "Піраміди", by: "parent", language: "uk" } });
  expect((await put(0, target)).error.code).toBe("version_conflict");
  expect((await put(1, null)).data).toMatchObject({ version: 2, link: null });
  expect((await put(1, target)).error.code).toBe("version_conflict");
  expect((await put(2, target)).data.version).toBe(3);
  // Several Shorts of one lesson.
  expect((await put(0, target, LOOSE2)).data.link.lessonId).toBe(kidsLesson);
  const links = await linksFor(family, { kind: "kids", channelId: channelId("kids") });
  expect(links!.of([OWN, LOOSE, LOOSE2, FOREIGN]).map(l => [l.videoId, l.type, l.by])).toEqual([[OWN, "lesson", "app"], [LOOSE, "short", "parent"], [LOOSE2, "short", "parent"]]);
  const journal = (await db.query("select event, actor, before->>'version' as was, after->>'version' as now from public.growth_events where family_id=$1 and video_id=$2 order by id", [family, LOOSE])).rows;
  expect(journal).toEqual([[null, "1"], ["1", "2"], ["2", "3"]].map(([was, now]) => ({ event: "video.linked", actor: parent, was, now })));
});
it("refuses the other channel's lesson or video and never touches what the upload recorded (Q14)", async () => {
  const id = "TEST0000004";
  expect((await put(0, { lessonId: adultModule, short: false }, id)).error.code).toBe("wrong_channel");
  expect((await put(0, { lessonId: parent, short: false }, id)).error.code).toBe("not_found");
  expect((await put(0, { lessonId: kidsLesson, short: false }, FOREIGN)).error.code).toBe("wrong_channel");
  expect((await put(0, { lessonId: adultModule, short: false }, id, "adult")).error.code).toBe("wrong_channel");
  expect((await put(0, { lessonId: kidsLesson, short: false }, OWN)).error.code).toBe("version_conflict");
  expect((await db.query("select 1 from public.growth_videos where video_id = any($1)", [[id, FOREIGN, OWN]])).rowCount).toBe(0);
});
it("lets only the parent's own session of this site in (Q01)", async () => {
  expect((await put(0, null, "TEST0000005", "kids", "https://evil.test")).error.code).toBe("forbidden");
  as({ role: "child", parentMode: "active" }); expect((await get()).error.code).toBe("forbidden");
  f.session = { kind: "anonymous" }; expect((await put(3, null)).error.code).toBe("signed_out"); as();
});
