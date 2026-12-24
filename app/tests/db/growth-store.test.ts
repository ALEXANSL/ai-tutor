/** YTGC T4 (Q01, Q06, Q11): the growth tables and `server/youtube-growth/store` against a real database. */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readCell, type Channel, type Report } from "@/lib/youtube-growth/contracts";
import { forFamily } from "@/server/db/family-scope";
import { connectionId } from "@/server/youtube-growth/auth/connection";
import { commitBatch, discardBatch, listBatches, purgeGrowth, readReport, stageBatch, stagedBatch, type NewBatch } from "@/server/youtube-growth/store/batches";
import { asRole, connect, createAuthUser, defaults, errorCode } from "./helpers";

let db: pg.Client;
let one = "", two = "", parent = "", parentAuth = "", childAuth = "", stranger = "";
const kids: Channel = { kind: "kids", channelId: `UC${"k".repeat(22)}` }, adult: Channel = { kind: "adult", channelId: `UC${"a".repeat(22)}` };
const SUM = "1".repeat(64), SUM2 = "2".repeat(64), SESSION = "e".repeat(64);
const V1 = "TEST0000001", V2 = "TEST0000002";

/** Just enough of the Supabase client for the store, as the service role, one statement at a time. */
let queue: Promise<unknown> = Promise.resolve();
let failInsertInto = "";
function client(): SupabaseClient {
  const send = (sql: string, args: unknown[], shape: (rows: Record<string, unknown>[]) => unknown = rows => rows) => {
    const work = queue.then(async () => {
      await db.query("set role service_role");
      try { return { data: shape((await db.query(sql, args)).rows), error: null }; }
      catch (e) { return { data: null, error: e as { code: string } }; }
      finally { await db.query("reset role"); }
    });
    queue = work;
    return work;
  };
  const value = (v: unknown) => (v && typeof v === "object" ? JSON.stringify(v) : v);
  const from = (table: string) => {
    const where: [string, string, unknown][] = [], orders: string[] = [];
    let verb = "select", columns = "*", max = 1000, one = false, list: Record<string, unknown>[] = [];
    const run = () => {
      const args: unknown[] = [], put = (v: unknown) => { args.push(value(v)); return `$${args.length}`; };
      // Dates as text, the way PostgREST sends them.
      const cols = columns.split(",").map(c => (/^(period_from|period_to|day)$/.test(c) ? `${c}::text` : c)).join(",");
      if (verb === "insert") {
        if (table === failInsertInto) return Promise.resolve({ data: null, error: { code: "57014" } });
        const keys = Object.keys(list[0]!);
        const rows = list.map(r => `(${keys.map(k => put(r[k])).join(",")})`).join(",");
        return send(`insert into public.${table} (${keys.join(",")}) values ${rows}${columns === "*" ? "" : ` returning ${cols}`}`, args, rows => (one ? rows[0] : rows));
      }
      const filter = where.map(([k, op, v]) => `${k} ${op} ${put(v)}`).join(" and ");
      return verb === "delete" ? send(`delete from public.${table} where ${filter}`, args)
        : send(`select ${cols} from public.${table} where ${filter}${orders.length ? ` order by ${orders.join(",")}` : ""} limit ${max}`, args, rows => (one ? rows[0] ?? null : rows));
    };
    const api = {
      select(c: string) { columns = c; return api; }, insert(r: Record<string, unknown>[]) { verb = "insert"; list = r; return api; }, delete() { verb = "delete"; return api; },
      eq(k: string, v: unknown) { where.push([k, "=", v]); return api; }, gt(k: string, v: unknown) { where.push([k, ">", v]); return api; }, gte(k: string, v: unknown) { where.push([k, ">=", v]); return api; },
      order(k: string, o: { ascending: boolean }) { orders.push(`${k} ${o.ascending ? "asc" : "desc"}`); return api; }, limit(n: number) { max = n; return api; },
      returns: () => api, single() { one = true; return api; }, maybeSingle() { one = true; return api; },
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => run().then(ok, bad),
    };
    return api;
  };
  const rpc = (name: string, input: Record<string, unknown>) => {
    const keys = Object.keys(input);
    return send(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")}) as r`, keys.map(k => input[k]), rows => rows[0]!.r);
  };
  return { from, rpc } as unknown as SupabaseClient;
}
const scope = (family = one) => forFamily(family, client());

const period = { from: "2026-12-03", to: "2026-12-04" };
const base = (channel: Channel) => ({
  ...channel, requested: period, coverage: { ...period, missingDays: [] }, retrievedAt: "2026-12-20T10:00:00.000Z", revision: { mode: "live" as const },
});
function studio(channel: Channel, views = 20): Report[] {
  const common = { ...base(channel), source: "studio" as const, timezone: null };
  return [
    { ...common, profile: "studio_total", rowScope: "all", warnings: ["unknown_timezone"], columns: [{ metric: "views", unit: "count" }], rows: [{ cells: [readCell(31)] }] },
    { ...common, profile: "studio_videos", rowScope: "all", warnings: ["unknown_timezone"], columns: [{ metric: "views", unit: "count" }, { metric: "subscribersStudio", unit: "count" }],
      rows: [{ videoId: V1, cells: [readCell(views), readCell(1)] }, { videoId: V2, cells: [readCell(10), readCell(null)] }] },
    { ...common, profile: "studio_days", rowScope: "all", warnings: ["unknown_timezone"], columns: [{ metric: "views", unit: "count" }],
      rows: [{ date: "2026-12-03", cells: [readCell(15)] }, { date: "2026-12-04", cells: [readCell(16)] }] },
  ];
}
const files = (over: Partial<NewBatch> = {}): NewBatch => ({ channel: kids, reports: studio(over.channel ?? kids), checksum: SUM, createdBy: parent, sessionRef: SESSION, ...over });
const stage = (over: Partial<NewBatch> = {}, family = one) => stageBatch(family, files(over), scope(family));
const commit = (batchId: string, expected = 0, family = one, session: string | null = SESSION) => commitBatch(family, batchId, expected, session, scope(family));
const importNow = async (over: Partial<NewBatch> = {}, expected = 0) => commit((await stage(over)).batchId, expected);
const count = async (table: string) => Number((await db.query(`select count(*) from public.${table}`)).rows[0].count);

const google = (channel: Channel, connectionVersion: string, retrievedAt = new Date()): NewBatch => ({
  channel, checksum: SUM, connectionVersion, expiresAt: new Date(retrievedAt.getTime() + 30 * 86_400_000),
  reports: [{ ...base(channel), retrievedAt: retrievedAt.toISOString(), source: "analytics", timezone: "America/Los_Angeles", profile: "video", rowScope: "all", warnings: [], columns: [{ metric: "views", unit: "count" }], rows: [{ videoId: V1, cells: [readCell(5)] }] }],
});
async function connectKey(family: string, channel: Channel, version = randomUUID()) {
  await db.query(`insert into public.jobs (id, family_id, type, status, payload) values ($1, $2, $3, 'done', $4) on conflict (id) do update set payload = excluded.payload`,
    [connectionId(family, channel.kind), family, `youtube.growth.${channel.kind}`, JSON.stringify({ version, channelId: channel.channelId, token: "sealed" })]);
  return version;
}

beforeAll(async () => {
  db = connect();
  await db.connect();
  await db.query("delete from public.families");
  const register = async (auth: string, role: string) => (await db.query("select * from public.register_app_user($1, $2, $3)", [auth, role, JSON.stringify(defaults)])).rows[0] as { app_user_id: string; family_id: string };
  parentAuth = await createAuthUser(db, "growth.parent@example.com");
  childAuth = await createAuthUser(db, "growth.child@example.com");
  const p = await register(parentAuth, "parent");
  await register(childAuth, "child");
  one = p.family_id; parent = p.app_user_id;
  two = (await db.query("insert into public.families (timezone, locale) values ('UTC', 'uk') returning id")).rows[0].id;
  stranger = (await db.query("insert into public.app_users (family_id, role, auth_user_id) values ($1, 'parent', $2) returning id", [two, await createAuthUser(db, "growth.stranger@example.com")])).rows[0].id;
});
afterAll(async () => { await db.query("delete from public.families"); await db.end(); });
beforeEach(async () => {
  failInsertInto = "";
  for (const t of ["growth_batches", "growth_actions", "growth_videos", "growth_events"]) await db.query(`delete from public.${t}`);
  await db.query("delete from public.jobs where type like 'youtube.growth.%'");
});

describe("who can reach it (Q01)", () => {
  it("shows nothing to any browser, the parent's included", async () => {
    await importNow();
    for (const who of [{ role: "anon" as const }, { role: "authenticated" as const, sub: childAuth }, { role: "authenticated" as const, sub: parentAuth }])
      for (const t of ["growth_batches", "growth_facts", "growth_videos", "growth_actions", "growth_variants", "growth_events"])
        expect(await asRole(db, who, () => errorCode(db, `select * from public.${t}`)), `${who.role} ${t}`).toBe("42501");
    expect(await asRole(db, { role: "authenticated", sub: parentAuth }, () => errorCode(db, "select public.growth_purge()"))).toBe("42501");
    expect(await asRole(db, { role: "authenticated", sub: parentAuth }, () => errorCode(db, "select public.growth_commit_batch($1, $1, 0)", [one]))).toBe("42501");
  });
  it("answers another family as if there were no such batch", async () => {
    const { batchId } = await stage();
    expect(await commit(batchId, 0, two)).toEqual({ result: "not_found" });
    expect(await stagedBatch(two, kids, batchId, SESSION, scope(two))).toBeNull();
    await discardBatch(two, batchId, scope(two));
    expect(await commit(batchId)).toMatchObject({ result: "committed" });
    expect(await listBatches(two, kids, "studio", undefined, scope(two))).toEqual([]);
    const [mine] = await listBatches(one, kids, "studio", undefined, scope());
    // Even a stolen batch id gives no rows.
    await expect(readReport(two, kids, mine!, "studio_days", scope(two))).rejects.toMatchObject({ code: "invalid_data" });
  });
  it("keeps a preview to the session that made it", async () => {
    const { batchId } = await stage();
    expect(await stagedBatch(one, kids, batchId, "f".repeat(64), scope())).toBeNull();
    expect(await commit(batchId, 0, one, "f".repeat(64))).toEqual({ result: "not_found" });
    expect(await commit(batchId, 0, one, null)).toEqual({ result: "not_found" });
    expect(await stagedBatch(one, kids, batchId, SESSION, scope())).toMatchObject({ id: batchId, revision: null });
  });
  it("lets the database refuse a row that joins two families or two channels", async () => {
    const { batchId } = await stage();
    await db.query("begin");
    const refuse = async (sql: string, args: unknown[]) => expect(await errorCode(db, sql, args), sql).toBe("23503");
    await refuse("insert into public.growth_facts (batch_id, family_id, profile, row_no, cells) values ($1, $2, 'summary', 0, '[]')", [batchId, two]);
    const video = "insert into public.growth_videos (family_id, kind, channel_id, video_id, item_type, parent_video_id, job_id, changed_by, request_id) values ($1, $2, $3, $4, $5, $6, $7, $8, gen_random_uuid())";
    const job = (await db.query("insert into public.jobs (family_id, type, status, payload) values ($1, 'presentation.deck', 'done', '{}') returning id", [one])).rows[0].id;
    await refuse(video, [two, "kids", kids.channelId, V1, "lesson", null, job, null]);
    await refuse(video, [one, "kids", kids.channelId, V1, "lesson", null, null, stranger]);
    await db.query(video, [one, "adult", adult.channelId, V1, "course_module", null, null, parent]);
    await refuse(video, [one, "kids", kids.channelId, V2, "short", V1, null, parent]);
    await refuse("insert into public.growth_actions (family_id, kind, channel_id, video_id, create_key, request_id) values ($1, 'kids', $2, $3, gen_random_uuid(), gen_random_uuid())", [one, kids.channelId, V1]);
    // The same video can't be on both channels either.
    expect(await errorCode(db, video, [one, "kids", kids.channelId, V1, "lesson", null, null, parent])).toBe("23505");
    await db.query("rollback");
  });
});

describe("one visible version (Q06)", () => {
  it("gives back what was stored, gaps and levels included", async () => {
    await importNow({ details: new Map([[V1, { title: "=Тема, частина 1", durationSeconds: 600 }]]) });
    const [batch] = await listBatches(one, kids, "studio", undefined, scope());
    expect(batch).toMatchObject({ revision: 1, period });
    const videos = await readReport(one, kids, batch!, "studio_videos", scope());
    expect(videos!.report.rows).toEqual([{ videoId: V1, cells: [readCell(20), readCell(1)] }, { videoId: V2, cells: [readCell(10), { quality: "missing", value: null }] }]);
    expect(videos!.details.get(V1)).toEqual({ title: "=Тема, частина 1", durationSeconds: 600 });
    expect((await readReport(one, kids, batch!, "studio_days", scope()))!.report.rows).toEqual([{ date: "2026-12-03", cells: [readCell(15)] }, { date: "2026-12-04", cells: [readCell(16)] }]);
    expect(await readReport(one, kids, batch!, "studio_chart", scope())).toBeNull();
  });
  it("reads more rows than one page", async () => {
    const rows = Array.from({ length: 2345 }, (_, i) => ({ videoId: `v${String(i).padStart(10, "0")}`, cells: [readCell(i)] }));
    await importNow({ reports: [{ ...studio(kids)[1]!, columns: [{ metric: "views", unit: "count" }], rows } as Report] });
    const [batch] = await listBatches(one, kids, "studio", undefined, scope());
    expect((await readReport(one, kids, batch!, "studio_videos", scope()))!.report.rows).toEqual(rows);
  });
  it("shows the old version until the new one is committed whole", async () => {
    await importNow();
    const next = await stage({ checksum: SUM2, reports: studio(kids, 21) });
    expect(await listBatches(one, kids, "studio", undefined, scope())).toMatchObject([{ revision: 1, checksum: SUM }]);
    expect(await commit(next.batchId, 1)).toMatchObject({ result: "committed", revision: 2 });
    expect(await listBatches(one, kids, "studio", undefined, scope())).toMatchObject([{ revision: 2, checksum: SUM2 }]);
    // The lost answer asked for again.
    expect(await commit(next.batchId, 1)).toMatchObject({ result: "committed", revision: 2 });
    expect((await db.query("select event, after ->> 'revision' as r from public.growth_events order by id")).rows).toEqual([{ event: "batch.committed", r: "1" }, { event: "batch.committed", r: "2" }]);
  });
  it("leaves nothing behind when storing breaks half-way", async () => {
    await importNow();
    failInsertInto = "growth_facts";
    await expect(stage({ checksum: SUM2 })).rejects.toMatchObject({ code: "source_unavailable" });
    expect(await count("growth_batches")).toBe(1);
  });
  it("does nothing for the same files and refuses them for the other channel (Q05)", async () => {
    const first = await importNow();
    expect(await importNow({}, 1)).toEqual({ ...first, result: "unchanged" });
    expect(await count("growth_batches")).toBe(1);
    const other = await stage({ channel: adult });
    expect(await commit(other.batchId)).toEqual({ result: "other_channel" });
    // Another family learns nothing from that.
    const foreign = await stageBatch(two, files({ createdBy: undefined }), scope(two));
    expect(await commit(foreign.batchId, 0, two)).toMatchObject({ result: "committed", revision: 1 });
  });
  it("refuses a version the parent has not seen", async () => {
    const a = await stage(), b = await stage({ checksum: SUM2 });
    expect(await commit(a.batchId)).toMatchObject({ result: "committed" });
    expect(await commit(b.batchId)).toEqual({ result: "version_conflict", revision: 1 });
    expect(await listBatches(one, kids, "studio", undefined, scope())).toMatchObject([{ checksum: SUM }]);
  });
  it("closes a batch for good", async () => {
    const done = await importNow() as { batchId: string };
    await db.query("begin");
    expect(await errorCode(db, "insert into public.growth_facts (batch_id, family_id, profile, row_no, cells) values ($1, $2, 'summary', 0, '[]')", [done.batchId, one])).toBe("55000");
    await db.query("rollback");
    await discardBatch(one, done.batchId, scope());
    expect(await count("growth_batches")).toBe(1);
  });
  it("refuses a report of another channel and a header without rows", async () => {
    await expect(stage({ channel: adult, reports: studio(kids) })).rejects.toMatchObject({ code: "wrong_channel" });
    const empty = await stage({ reports: [{ ...studio(kids)[1]!, rows: [] } as Report] });
    expect(await commit(empty.batchId)).toEqual({ result: "empty" });
  });
});

describe("numbers read from Google (Q11)", () => {
  const list = (version: string) => listBatches(one, kids, "analytics", version, scope());
  it("disappear together with the key, and Studio files stay", async () => {
    const version = await connectKey(one, kids);
    await importNow();
    expect(await commit((await stageBatch(one, google(kids, version), scope())).batchId, 0, one, null)).toMatchObject({ result: "committed" });
    expect(await list(version)).toHaveLength(1);
    await db.query("delete from public.jobs where id = $1", [connectionId(one, "kids")]);
    expect((await db.query("select source from public.growth_batches")).rows).toEqual([{ source: "studio" }]);
  });
  it("are refused when the connection changed while Google was answering", async () => {
    const old = await connectKey(one, kids);
    const late = await stageBatch(one, google(kids, old), scope());
    const now = await connectKey(one, kids);
    expect(await commit(late.batchId, 0, one, null)).toEqual({ result: "connection_changed" });
    const moved = await stageBatch(one, google(kids, now), scope());
    await connectKey(one, { kind: "kids", channelId: adult.channelId }, now);
    expect(await commit(moved.batchId, 0, one, null)).toEqual({ result: "connection_changed" });
    expect(await count("growth_batches")).toBe(0);
  });
  it("are not shown to a newer connection, and the clean-up removes them", async () => {
    const old = await connectKey(one, kids);
    await commit((await stageBatch(one, google(kids, old), scope())).batchId, 0, one, null);
    const now = await connectKey(one, kids);
    expect(await list(now)).toEqual([]);
    expect(await purgeGrowth(client())).toBe(1);
    expect(await count("growth_facts")).toBe(0);
  });
  it("live no longer than 30 days (Q26)", async () => {
    const version = await connectKey(one, kids);
    const batch = google(kids, version);
    await expect(stageBatch(one, { ...batch, expiresAt: new Date(batch.expiresAt!.getTime() + 60_000) }, scope())).rejects.toMatchObject({ code: "source_unavailable" });
    await commit((await stageBatch(one, google(kids, version, new Date(Date.now() - 31 * 86_400_000)), scope())).batchId, 0, one, null);
    expect(await list(version)).toEqual([]);
    expect(await purgeGrowth(client())).toBe(1);
  });
  it("need a connection, and a Studio file can't pretend to have one", async () => {
    await expect(stageBatch(one, { ...google(kids, randomUUID()), connectionVersion: undefined }, scope())).rejects.toMatchObject({ code: "invalid_data" });
    await expect(stage({ connectionVersion: randomUUID() })).rejects.toMatchObject({ code: "invalid_data" });
  });
  it("clears a forgotten preview and an old replaced version, and nothing else", async () => {
    await importNow();
    await importNow({ checksum: SUM2 }, 1);
    const left = await stage({ checksum: "3".repeat(64) });
    expect(await purgeGrowth(client())).toBe(0);
    await db.query("update public.growth_batches set staged_until = now() - interval '1 minute' where id = $1", [left.batchId]);
    expect(await commit(left.batchId, 2)).toEqual({ result: "not_found" });
    await db.query("alter table public.growth_batches disable trigger growth_batches_touch");
    await db.query("update public.growth_batches set updated_at = now() - interval '31 days'");
    await db.query("alter table public.growth_batches enable trigger growth_batches_touch");
    expect(await purgeGrowth(client())).toBe(2);
    expect(await listBatches(one, kids, "studio", undefined, scope())).toMatchObject([{ revision: 2 }]);
  });
});

describe("the parent's decisions (YT-14)", () => {
  const as = async <T>(fn: () => Promise<T>) => { await db.query("set role service_role"); try { return await fn(); } finally { await db.query("reset role"); } };
  const sql = (text: string, args: unknown[] = []) => as(() => db.query(text, args));
  async function action() {
    await sql("insert into public.growth_videos (family_id, kind, channel_id, video_id, changed_by, request_id) values ($1, 'kids', $2, $3, $4, gen_random_uuid())", [one, kids.channelId, V1, parent]);
    return (await sql("insert into public.growth_actions (family_id, kind, channel_id, video_id, changed_by, create_key, request_id) values ($1, 'kids', $2, $3, $4, gen_random_uuid(), gen_random_uuid()) returning id", [one, kids.channelId, V1, parent])).rows[0].id as string;
  }
  const move = (id: string, version: number, set: string) => sql(`update public.growth_actions set ${set}, changed_by = $3, request_id = gen_random_uuid() where id = $1 and version = $2 returning version`, [id, version, parent]);

  it("count versions themselves and write their own journal", async () => {
    const id = await action();
    expect((await move(id, 1, "status = 'in_review', version = 77")).rows).toEqual([{ version: 2 }]);
    // The second tab still holds version 1.
    expect((await move(id, 1, "status = 'draft'")).rows).toEqual([]);
    const { rows } = await db.query("select event, actor, before ->> 'status' as was, after ->> 'status' as now, video_id from public.growth_events order by id");
    expect(rows).toEqual([
      { event: "action.created", actor: parent, was: null, now: "draft", video_id: V1 },
      { event: "action.changed", actor: parent, was: "draft", now: "in_review", video_id: V1 },
    ]);
    await expect(sql("update public.growth_events set event = 'video.linked'")).rejects.toMatchObject({ code: "42501" });
  });
  it("allow one open action per video and reason", async () => {
    const id = await action();
    const again = () => sql("insert into public.growth_actions (family_id, kind, channel_id, video_id, create_key, request_id) values ($1, 'kids', $2, $3, gen_random_uuid(), gen_random_uuid())", [one, kids.channelId, V1]);
    await expect(again()).rejects.toMatchObject({ code: "23505" });
    await move(id, 1, "status = 'rejected', reason = 'не те'");
    await again();
  });
  it("need a reason, a date, a variant and a proof where the workflow asks for them", async () => {
    const id = await action();
    for (const set of ["status = 'rejected'", "status = 'deferred', reason = 'потім'", "status = 'approved'"]) await expect(move(id, 1, set), set).rejects.toMatchObject({ code: "23514" });
    const variant = (action: string, slot: number, version = 1) => sql("insert into public.growth_variants (family_id, action_id, slot, version, field, content, changed_by, request_id) values ($1, $2, $3, $4, 'title', '{\"text\":\"Назва\"}', $5, gen_random_uuid()) returning id", [one, action, slot, version, parent]);
    const chosen = (await variant(id, 1)).rows[0].id;
    await variant(id, 1, 2);
    await expect(variant(id, 1)).rejects.toMatchObject({ code: "23505" });
    await expect(variant(id, 4)).rejects.toMatchObject({ code: "23514" });
    await expect(sql("update public.growth_variants set slot = 2")).rejects.toMatchObject({ code: "42501" });
    await expect(move(id, 1, `status = 'approved', chosen_variant_id = '${randomUUID()}'`)).rejects.toMatchObject({ code: "23503" });
    expect((await move(id, 1, `status = 'approved', chosen_variant_id = '${chosen}'`)).rows).toEqual([{ version: 2 }]);
    await expect(move(id, 2, "status = 'observed'")).rejects.toMatchObject({ code: "23514" });
    // Everything goes with the video, the chosen variant included.
    await sql("delete from public.growth_videos where video_id = $1", [V1]);
    expect(await count("growth_variants")).toBe(0);
  });
  it("keep the video when its lesson is deleted, without calling that a decision", async () => {
    const job = (await db.query("insert into public.jobs (family_id, type, status, payload) values ($1, 'presentation.deck', 'done', '{}') returning id", [one])).rows[0].id;
    await sql("insert into public.growth_videos (family_id, kind, channel_id, video_id, item_type, job_id, link_method, changed_by, request_id) values ($1, 'kids', $2, $3, 'lesson', $4, 'parent', $5, gen_random_uuid())", [one, kids.channelId, V1, job, parent]);
    await db.query("delete from public.jobs where id = $1", [job]);
    expect((await db.query("select job_id, family_id, version from public.growth_videos")).rows).toEqual([{ job_id: null, family_id: one, version: 1 }]);
    expect((await db.query("select event from public.growth_events")).rows).toEqual([{ event: "video.linked" }]);
  });
});
