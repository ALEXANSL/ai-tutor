import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** A tiny `jobs` table: every write is visible, filters behave like the real query builder. */
const f = vi.hoisted(() => ({
  rows: new Map<string, { family: string; type: string; payload: Record<string, unknown> }>(),
  session: { kind: "anonymous" } as Record<string, unknown>,
  flags: { ui: true, read: true },
  drive: vi.fn(), publish: vi.fn(), tidy: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/env", () => ({
  getServerSecret: (n: string) => ({ GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret" } as Record<string, string>)[n] ?? null,
  getAppBaseUrl: () => "https://app.test",
}));
vi.mock("@/lib/youtube-growth/flags", () => ({ GROWTH_FLAGS: f.flags }));
vi.mock("@/server/auth/session", () => ({ getSessionContext: async () => f.session }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccount: async () => {
  if (f.session.role !== "parent") throw new Error("NEXT_REDIRECT");
  return { familyId: f.session.familyId, ctx: f.session, via: "account" };
} }));
vi.mock("@/server/voice/http", () => ({ sameOrigin: (r: Request) => r.headers.get("origin") === new URL(r.url).origin }));
vi.mock("@/server/drive/oauth", () => ({ connectGoogleDrive: f.drive, STATE_COOKIE: "gdrive_oauth_state" }));
vi.mock("@/server/drive/service", () => ({ getServiceAccountEmail: () => "service@test" }));
vi.mock("@/server/drive/google", () => ({ DriveError: class extends Error {} }));
vi.mock("@/server/youtube/connect", () => ({ connectYouTube: f.publish }));
vi.mock("@/server/youtube/agent", () => ({ keepChannelTidy: f.tidy }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: (family: string) => {
  const query = (act: (ids: string[]) => unknown) => {
    const filters: ((id: string) => boolean)[] = [id => f.rows.get(id)!.family === family];
    const run = () => act([...f.rows.keys()].filter(id => filters.every(ok => ok(id))));
    const q = {
      eq(column: string, value: string) {
        filters.push(id => { const row = f.rows.get(id)!; return column === "id" ? id === value : column === "type" ? row.type === value : row.payload.version === value; });
        return q;
      },
      maybeSingle: async () => ({ data: run() ?? null, error: null }),
      then: (done: (r: { error: null }) => unknown) => { run(); return Promise.resolve({ error: null }).then(done); },
    };
    return q;
  };
  return {
    select: () => query(ids => ids[0] && { payload: f.rows.get(ids[0])!.payload }),
    update: (_t: string, v: { payload: Record<string, unknown> }) => query(ids => ids.forEach(id => { f.rows.get(id)!.payload = v.payload; })),
    delete: () => query(ids => ids.forEach(id => f.rows.delete(id))),
    upsert: async (_t: string, rows: { id: string; type: string; payload: Record<string, unknown> }[]) => { rows.forEach(r => f.rows.set(r.id, { family, type: r.type, payload: r.payload })); return { error: null }; },
  };
} }));

import { getYouTubeSettings, saveYouTubeSettings, sealToken, type YouTubeSettings } from "@/server/youtube/settings";
import { GET as callback } from "@/app/api/google/drive/callback/route";
import { POST as connect } from "@/app/api/parent/youtube-growth/[kind]/connect/route";
import { POST as disconnectRoute } from "@/app/api/parent/youtube-growth/[kind]/disconnect/route";
import { GET as capabilities } from "@/app/api/parent/youtube-growth/[kind]/capabilities/route";
import { assertStillCurrent, connectionView, openConnection } from "./connection";
import { GROWTH_COOKIE, GROWTH_TTL_SECONDS } from "./flow";
import { GROWTH_SCOPES } from "./google";

const K = "UC" + "k".repeat(22), A = "UC" + "a".repeat(22);
const parent = { kind: "user", role: "parent", familyId: "F1", appUserId: "U1", parentMode: "none" };
const ORIGIN = "https://app.test";
const params = (kind: string) => ({ params: Promise.resolve({ kind }) });
const publishing = (channelId: string): YouTubeSettings => ({ token: sealToken("publishing"), channelId, channelTitle: "Канал", channelHandle: null, connectedAt: "2026-12-01T00:00:00Z", auto: true, privacy: "public", playlists: {} });

/** What Google answers; a test changes only what it is about. */
const google = { channel: K, scope: GROWTH_SCOPES.join(" "), token: 200, tokenError: "", revoke: 200, revokeError: "" };
const sent: { url: string; body: string }[] = [];
beforeEach(async () => {
  f.rows.clear(); sent.length = 0; f.session = parent; f.flags.read = true; f.drive.mockReset(); f.publish.mockReset(); f.tidy.mockReset();
  Object.assign(google, { channel: K, scope: GROWTH_SCOPES.join(" "), token: 200, tokenError: "", revoke: 200, revokeError: "" });
  await saveYouTubeSettings("F1", publishing(K), "kids"); await saveYouTubeSettings("F1", publishing(A), "adult");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    sent.push({ url, body: String(init?.body ?? "") });
    if (url.includes("/revoke")) return Response.json({ error: google.revokeError }, { status: google.revoke });
    if (url.includes("/token")) return Response.json(google.tokenError ? { error: google.tokenError } : { access_token: "ACCESS", refresh_token: "REFRESH-SECRET", scope: google.scope }, { status: google.token });
    return Response.json({ items: [{ id: google.channel, snippet: { title: "Канал" } }] });
  }));
});

const post = (path: string, body?: unknown, origin = ORIGIN) => new NextRequest(`${ORIGIN}${path}`, { method: "POST", headers: { origin }, body: body === undefined ? undefined : JSON.stringify(body) });
async function start(kind = "kids") {
  const res = await connect(post(`/api/parent/youtube-growth/${kind}/connect`), params(kind));
  return { res, url: new URL(res.headers.get("location")!), cookie: res.cookies.get(GROWTH_COOKIE)?.value ?? "" };
}
const comeBack = (query: Record<string, string>, cookies: Record<string, string>) => callback(new NextRequest(`${ORIGIN}/api/google/drive/callback?${new URLSearchParams(query)}`, {
  headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") },
}));
async function consent(kind = "kids", over: Record<string, string> = { code: "CODE" }) {
  const { url, cookie } = await start(kind);
  const state = url.searchParams.get("state")!;
  return { state, cookie, res: await comeBack({ state, ...over }, { [GROWTH_COOKIE]: cookie }) };
}
const growthRow = (kind = "kids") => [...f.rows.values()].find(r => r.type === `youtube.growth.${kind}`);
const outcome = (res: Response) => new URL(res.headers.get("location")!).search;
const publishingRows = () => JSON.stringify([...f.rows.values()].filter(r => r.type.startsWith("youtube.settings")));

describe("Q01: who gets in", () => {
  it.each([
    ["guest", { kind: "anonymous" }, 401], ["stranger", { kind: "forbidden" }, 403],
    ["child", { ...parent, role: "child" }, 403], ["child with an expired dad mode", { ...parent, role: "child", parentMode: "expired" }, 403],
  ])("refuses a %s everywhere", async (_name, session, status) => {
    await consent(); f.session = session; const before = JSON.stringify([...f.rows]);
    const version = growthRow()!.payload.version;
    expect((await capabilities(new NextRequest(`${ORIGIN}/x`), params("kids"))).status).toBe(status);
    expect((await connect(post("/x"), params("kids"))).status).toBe(status);
    expect((await disconnectRoute(post("/x", { mode: "off", version }), params("kids"))).status).toBe(status);
    expect(JSON.stringify([...f.rows])).toBe(before);
  });
  it("lets dad mode look but not handle the key", async () => {
    await consent(); f.session = { ...parent, role: "child", parentMode: "active" };
    const view = await capabilities(new NextRequest(`${ORIGIN}/x`), params("kids"));
    expect(await view.json()).toMatchObject({ data: { state: "connected", canManage: false } });
    expect((await connect(post("/x"), params("kids"))).status).toBe(403);
    expect((await disconnectRoute(post("/x", { mode: "off", version: growthRow()!.payload.version }), params("kids"))).status).toBe(403);
  });
  it("shows nothing of another family, a made-up channel or another site", async () => {
    await consent(); const version = growthRow()!.payload.version;
    expect((await capabilities(new NextRequest(`${ORIGIN}/x`), params("other"))).status).toBe(404);
    expect((await disconnectRoute(post("/x", { mode: "off", version }, "https://evil.test"), params("kids"))).status).toBe(403);
    f.session = { ...parent, familyId: "F2", appUserId: "U2" };
    expect((await (await capabilities(new NextRequest(`${ORIGIN}/x`), params("kids"))).json()).data).toMatchObject({ state: "no_channel", channelTitle: null, version: null });
    expect((await disconnectRoute(post("/x", { mode: "off", version }), params("kids"))).status).toBe(409);
    expect(growthRow()).toBeDefined();
  });
});

describe("Q02: the consent", () => {
  it("asks for exactly two read-only permissions and keeps the key sealed in its own row", async () => {
    const { url } = await start();
    expect(url.searchParams.get("scope")).toBe(GROWTH_SCOPES.join(" "));
    expect(url.searchParams.get("include_granted_scopes")).toBe("false");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const before = publishingRows();
    const { res } = await consent();
    expect(outcome(res)).toBe("?kind=kids&analytics=connected");
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`${GROWTH_COOKIE}=;.*Max-Age=0`));
    expect(growthRow()!.payload).toMatchObject({ channelId: K });
    expect(JSON.stringify(growthRow())).not.toContain("REFRESH-SECRET");
    expect(publishingRows()).toBe(before);
    expect(sent.find(s => s.url.includes("/token"))!.body).toContain("code_verifier=");
  });
  it("connects the adult channel apart from the children's one", async () => {
    google.channel = A;
    expect(outcome((await consent("adult")).res)).toBe("?kind=adult&analytics=connected");
    expect(growthRow("adult")!.payload.channelId).toBe(A); expect(growthRow("kids")).toBeUndefined();
  });
  it("refuses a repeated, foreign, changed or late answer without asking Google", async () => {
    const { state, cookie } = await consent(); const row = JSON.stringify(growthRow()); sent.length = 0;
    const answers = [
      await comeBack({ state, code: "CODE" }, {}),
      await comeBack({ state: `${state}0`, code: "CODE" }, { [GROWTH_COOKIE]: cookie }),
      await comeBack({ state, code: "CODE" }, { [GROWTH_COOKIE]: `${cookie}x` }),
    ];
    f.session = { ...parent, appUserId: "U9" }; answers.push(await comeBack({ state, code: "CODE" }, { [GROWTH_COOKIE]: cookie }));
    f.session = { ...parent, familyId: "F2" }; answers.push(await comeBack({ state, code: "CODE" }, { [GROWTH_COOKIE]: cookie }));
    f.session = parent;
    vi.useFakeTimers({ now: Date.now() + GROWTH_TTL_SECONDS * 1000 + 1 });
    answers.push(await comeBack({ state, code: "CODE" }, { [GROWTH_COOKIE]: cookie })); vi.useRealTimers();
    expect(answers.map(outcome)).toEqual(Array(6).fill("?analytics_error=expired"));
    expect(sent).toEqual([]); expect(JSON.stringify(growthRow())).toBe(row);
  });
  it("keeps the working key after every kind of failure and logs no secret", async () => {
    await consent(); const row = JSON.stringify(growthRow()), publishingBefore = publishingRows();
    const tries: [Partial<typeof google>, Record<string, string>, string][] = [
      [{}, { error: "access_denied" }, "denied"], [{}, {}, "expired"],
      [{ channel: A }, { code: "CODE" }, "wrong_channel"],
      [{ scope: GROWTH_SCOPES[0] }, { code: "CODE" }, "missing_scope"],
      [{ token: 400, tokenError: "invalid_grant" }, { code: "CODE" }, "needs_auth"],
      [{ token: 500, tokenError: "internal" }, { code: "CODE" }, "source_unavailable"],
    ];
    for (const [change, query, reason] of tries) {
      Object.assign(google, { channel: K, scope: GROWTH_SCOPES.join(" "), token: 200, tokenError: "" }, change);
      expect(outcome((await consent("kids", query)).res)).toBe(`?kind=kids&analytics_error=${reason}`);
      expect(JSON.stringify(growthRow())).toBe(row);
    }
    expect(publishingRows()).toBe(publishingBefore);
    expect(sent.some(s => s.url.includes("/revoke"))).toBe(false);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/REFRESH|ACCESS|CODE|UC[ka]{3}/);
  });
  it("starts nothing while the center is off or the channel is not connected", async () => {
    f.flags.read = false;
    expect(outcome((await start()).res)).toBe("?kind=kids&analytics_error=feature_off");
    f.flags.read = true; f.session = { ...parent, familyId: "F2" };
    expect(outcome((await start()).res)).toBe("?kind=kids&analytics_error=no_channel");
  });
});

describe("Q03: Drive and publishing on the same callback", () => {
  it("still finishes Drive and both publishing channels", async () => {
    await comeBack({ state: "d1", code: "C" }, { gdrive_oauth_state: "d1", [GROWTH_COOKIE]: "left over" });
    expect(f.drive).toHaveBeenCalledOnce();
    await comeBack({ state: "y1", code: "C" }, { youtube_oauth_state: "y1", youtube_oauth_channel: "kids" });
    const adult = await comeBack({ state: "y2", code: "C" }, { youtube_oauth_state: "y2", youtube_oauth_channel: "adult" });
    expect(f.publish.mock.calls.map(c => c[3])).toEqual(["kids", "adult"]); expect(f.tidy).toHaveBeenCalledOnce();
    expect(adult.headers.get("location")).toContain("/parent/youtube?youtube=connected_adult");
    expect(growthRow()).toBeUndefined();
  });
  it("never passes a refused analytics answer on to them", async () => {
    await consent("kids", { error: "access_denied" });
    await comeBack({ state: "ytg_x", code: "C" }, { gdrive_oauth_state: "ytg_x", youtube_oauth_state: "ytg_x" });
    expect(f.drive).not.toHaveBeenCalled(); expect(f.publish).not.toHaveBeenCalled();
    expect((await getYouTubeSettings("F1", "kids"))?.channelId).toBe(K);
  });
});

describe("Q11: the channel or the key changes on the way", () => {
  it("drops an answer for a replaced, erased or other channel", async () => {
    await consent(); const access = await openConnection("F1", "kids");
    await expect(assertStillCurrent("F1", access)).resolves.toBeUndefined();
    await saveYouTubeSettings("F1", publishing(A), "kids");
    await expect(assertStillCurrent("F1", access)).rejects.toMatchObject({ code: "wrong_channel" });
    await expect(openConnection("F1", "kids")).rejects.toMatchObject({ code: "wrong_channel" });
    expect((await connectionView("F1", "kids", true)).state).toBe("wrong_channel");
    await saveYouTubeSettings("F1", publishing(K), "kids"); await consent();
    await expect(assertStillCurrent("F1", access)).rejects.toMatchObject({ code: "version_conflict" });
    await disconnectRoute(post("/x", { mode: "off", version: growthRow()!.payload.version }), params("kids"));
    await expect(assertStillCurrent("F1", access)).rejects.toMatchObject({ code: "not_connected" });
  });
  it("asks to connect again once Google rejects the key, but not after a passing failure", async () => {
    await consent();
    Object.assign(google, { token: 503, tokenError: "unavailable" });
    await expect(openConnection("F1", "kids")).rejects.toMatchObject({ code: "source_unavailable" });
    expect((await connectionView("F1", "kids", true)).state).toBe("connected");
    Object.assign(google, { token: 400, tokenError: "invalid_grant" });
    await expect(openConnection("F1", "kids")).rejects.toMatchObject({ code: "needs_auth" });
    expect((await connectionView("F1", "kids", true)).state).toBe("needs_auth");
  });
});

describe("Q29: switching off and revoking", () => {
  const send = (body: unknown) => disconnectRoute(post("/x", body), params("kids"));
  it("switches off by erasing the analytics key only, with the center off too", async () => {
    await consent(); const before = publishingRows(); f.flags.read = false; sent.length = 0;
    expect(await (await send({ mode: "off", version: growthRow()!.payload.version })).json()).toMatchObject({ data: { mode: "off", revokedAtGoogle: false } });
    expect(growthRow()).toBeUndefined(); expect(sent).toEqual([]); expect(publishingRows()).toBe(before);
  });
  it("revokes only with its own confirmation and the current version", async () => {
    await consent(); const version = growthRow()!.payload.version; sent.length = 0;
    expect((await send({ mode: "revoke", version })).status).toBe(422);
    expect((await send({ mode: "revoke", version: "11111111-1111-4111-8111-111111111111", confirmed: true })).status).toBe(409);
    expect(sent).toEqual([]);
    expect(await (await send({ mode: "revoke", version, confirmed: true })).json()).toMatchObject({ data: { mode: "revoke", revokedAtGoogle: true } });
    expect(sent[0]!.body).toBe("token=REFRESH-SECRET"); expect(growthRow()).toBeUndefined();
  });
  it("keeps the key when Google does not answer, and erases it when Google no longer knows it", async () => {
    await consent(); const body = { mode: "revoke", version: growthRow()!.payload.version, confirmed: true };
    google.revoke = 503;
    expect((await send(body)).status).toBe(503); expect(growthRow()).toBeDefined();
    Object.assign(google, { revoke: 400, revokeError: "invalid_token" });
    expect(await (await send(body)).json()).toMatchObject({ data: { revokedAtGoogle: false } }); expect(growthRow()).toBeUndefined();
  });
});
