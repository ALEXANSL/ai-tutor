// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const nav = vi.hoisted(() => ({ query: "", refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(nav.query), useRouter: () => nav }));
import type { ConnectionView, Kind } from "@/lib/youtube-growth/contracts";
import { GrowthCenter } from "./GrowthCenter";

// Made-up numbers only.
const VERSION = "11111111-1111-4111-8111-111111111111";
const connection = (kind: Kind, state: ConnectionView["state"] = "connected", canManage = true): ConnectionView =>
  ({ kind, state, canManage, channelTitle: null, verifiedAt: null, version: state === "not_connected" ? null : VERSION });
const answer = (url: URL) => {
  const kind = url.pathname.split("/")[4], period = { from: url.searchParams.get("from")!, to: url.searchParams.get("to")! };
  const failed = { state: "failed", error: { code: "timeout", message: "Google не відповів вчасно.", retryable: true } };
  const summary = { state: "ok", report: { profile: "summary", columns: [{ metric: "views", unit: "count" }], rows: [{ cells: [{ quality: "available", value: kind === "kids" ? 111 : 222 }] }] } };
  return { data: { kind, period, cards: [], sections: { summary, previous: failed, days: failed, videos: failed, traffic: failed } }, meta: { completeness: "complete", coverage: { ...period, missingDays: [] }, fetchedAt: new Date().toISOString() } };
};
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, waiting: { url: URL; init?: RequestInit; reply: (body: unknown) => Promise<void> }[];
const show = (query: string, kids = connection("kids"), adult = connection("adult")) => { nav.query = query; return act(async () => root.render(<GrowthCenter connections={{ kids, adult }} lastDay="2026-12-23" timeZone="Europe/Helsinki" news={null} />)); };
const click = (text: string) => act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === text)!.click(); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); waiting = []; nav.refresh.mockReset();
  vi.stubGlobal("fetch", vi.fn((path: string, init?: RequestInit) => new Promise(done => { waiting.push({ url: new URL(path, "https://app.test"), init, reply: body => act(async () => done({ json: async () => body })) }); })));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("Q08: one channel never shows another one's numbers", () => {
  it("cancels the children's request and ignores its late answer", async () => {
    await show(""); await show("kind=adult");
    const [kids, adult] = waiting;
    expect(kids!.init!.signal!.aborted).toBe(true);
    await adult!.reply(answer(adult!.url)); await kids!.reply(answer(kids!.url));
    expect(host.textContent).toContain("222"); expect(host.textContent).not.toContain("111");
  });
  it("drops an answer about another channel", async () => {
    await show("kind=adult"); await waiting[0]!.reply(answer(new URL(waiting[0]!.url.href.replace("adult", "kids"))));
    expect(host.textContent).not.toContain("111"); expect(host.textContent).toContain("Показників зараз немає");
  });
  it("shows each part's own failure, and the other panel works without a source beside it", async () => {
    await show("kind=both", connection("kids"), connection("adult", "not_connected"));
    expect(waiting).toHaveLength(1); await waiting[0]!.reply(answer(waiting[0]!.url));
    expect(host.textContent).toContain("111"); expect(host.textContent).toContain("Дні: немає даних"); expect(host.textContent).toContain("Немає джерела");
  });
});

it("shows impressions, and CTR only when its scale is beyond doubt", async () => {
  const reach = (ctr: number) => ({ state: "ok", report: { profile: "summary", columns: [{ metric: "impressions", unit: "count" }, { metric: "impressionsCtr", unit: "percent" }], rows: [{ cells: [{ quality: "available", value: 1200 }, { quality: "available", value: ctr }] }] } });
  for (const [query, ctr, text] of [["", 4.5, "CTR обкладинок: 4,5 %"], ["kind=adult", 0.045, "CTR дивись у YouTube Studio"]] as const) {
    await show(query); const asked = waiting.at(-1)!, body = answer(asked.url);
    Object.assign(body.data.sections, { reach: reach(ctr) }); await asked.reply(body);
    expect(host.textContent).toContain("Покази обкладинок"); expect(host.textContent).toContain(text);
  }
  await show("kind=kids"); const lone = waiting.at(-1)!, partly = answer(lone.url);
  Object.assign(partly.data.sections, { reach: reach(4.5), summary: partly.data.sections.previous }); await lone.reply(partly);
  expect(host.textContent).toContain("Підсумок: немає даних"); expect(host.textContent).toContain("CTR обкладинок: 4,5 %");
  await show("kind=adult"); await waiting.at(-1)!.reply(answer(waiting.at(-1)!.url));
  expect(host.textContent).toContain("Google не віддає їх застосунку");
});

it("says which day the numbers end on, and takes newer days only for a ready-made period", async () => {
  const newer = (url: URL) => { const body = answer(url), day = (d: string) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10); body.data.period = { from: day(body.data.period.from), to: day(body.data.period.to) }; return body; };
  await show("span=7"); expect(waiting[0]!.url.searchParams.get("latest")).toBe("1"); await waiting[0]!.reply(newer(waiting[0]!.url));
  expect(host.textContent).toContain("Дані по 22 груд"); expect(host.textContent).toContain("Новіших днів Google ще не віддав");
  await show("span=own&from=2026-12-01&to=2026-12-05"); const own = waiting.at(-1)!;
  expect(own.url.searchParams.has("latest")).toBe(false); await own.reply(newer(own.url)); expect(host.textContent).toContain("Показників зараз немає");
  await show("kind=both"); expect(waiting.slice(-2).map(w => w.url.searchParams.has("latest"))).toEqual([false, false]);
});

it("asks Google for nothing without a connection, and asks for the real state when a key dies", async () => {
  for (const state of ["off", "no_channel", "not_connected", "needs_auth", "wrong_channel"] as const) await show("", connection("kids", state));
  expect(waiting).toHaveLength(0);
  await show(""); await waiting[0]!.reply({ error: { code: "needs_auth", message: "x", retryable: false } });
  expect(nav.refresh).toHaveBeenCalledOnce();
});

describe("Q29: two different ways out", () => {
  // The tab also reads the list of Studio files; only changing requests matter here.
  const sent = () => waiting.filter(w => w.init?.method && w.init.method !== "GET");
  it("switches off with the current version and gives a receipt", async () => {
    await show("tab=sources"); await click("Вимкнути аналітику"); expect(sent()).toHaveLength(0); await click("Вимкнути");
    expect(JSON.parse(sent()[0]!.init!.body as string)).toEqual({ mode: "off", version: VERSION });
    await sent()[0]!.reply({ data: { kind: "kids", mode: "off", erasedAt: "", revokedAtGoogle: false } });
    expect(host.textContent).toContain("ключ стерто"); expect(nav.refresh).toHaveBeenCalledOnce();
  });
  it("names everything a revoke takes away and confirms it apart", async () => {
    await show("tab=sources"); await click("Відкликати доступ Google");
    expect(host.querySelector("dialog")!.textContent).toMatch(/YouTube.*Google Drive/);
    await click("Скасувати"); expect(sent()).toHaveLength(0);
    await click("Відкликати доступ Google"); await click("Відкликати все");
    expect(JSON.parse(sent()[0]!.init!.body as string)).toEqual({ mode: "revoke", version: VERSION, confirmed: true });
  });
  it("offers dad mode no key handling", async () => {
    await show("tab=sources", connection("kids", "connected", false)); const names = [...host.querySelectorAll("button")].map(b => b.textContent);
    expect(names).not.toContain("Вимкнути аналітику"); expect(names).not.toContain("Відкликати доступ Google");
    expect(names).toContain("Увійти моїм акаунтом Google"); expect(sent()).toHaveLength(0);
  });
});
