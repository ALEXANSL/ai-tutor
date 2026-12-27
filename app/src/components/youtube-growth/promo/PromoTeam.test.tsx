// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Promo, PromoRun } from "@/lib/youtube-growth/contracts";
import { PromoTeam } from "./PromoTeam";

const ID = "11111111-1111-4111-8111-111111111111";
const run = (over: Partial<PromoRun> = {}): PromoRun => ({ id: ID, kind: "kids", state: "ready", step: "review", at: "2026-12-27T19:00:00.000Z", wishes: "", spentUsd: 0.62, skill: "1", models: [], sources: [], check: "passed", report: "План чесний.", remarks: [], taken: [], error: null,
  plan: { summary: "Підсумок", topics: [{ title: "Дроби на кухні", query: "дроби", language: "uk", audience: "Школярі", difference: "d", goal: "g", check: "c", why: "Питають батьки", source: null }], videos: [], posts: [{ place: "Чат школи", why: "w", text: "Допис", videoId: "TEST0000001" }] }, ...over });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, answers: Promo[], calls: { path: string; init?: RequestInit }[];
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent!.includes(text));
const show = (...a: Partial<Promo>[]) => { answers = a.map(x => ({ skill: "1", latest: null, previous: null, ...x })); return act(async () => root.render(<PromoTeam kind="kids" when={x => x} link={p => ({ href: `?tab=${p.tab}`, onClick: () => undefined })} />)); };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("requestAnimationFrame", () => 0); vi.useFakeTimers(); calls = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => { calls.push({ path, init }); return { ok: true, status: 200, json: async () => ({ data: answers.length > 1 ? answers.shift() : answers[0] }) }; }));
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("starts only from the button that names the price, then watches until the plan is there", async () => {
  await show({}, { latest: run({ state: "working", step: "strategy", plan: null, check: null }) }, { latest: run() });
  expect(calls.map(c => c.init?.method)).toEqual([undefined]); expect(button("Зібрати план")!.textContent).toContain("0,5–1 $");
  await act(async () => { button("Зібрати план")!.click(); });
  expect(calls[1]).toMatchObject({ path: "/api/parent/youtube-growth/kids/promo", init: { method: "POST" } }); expect(host.querySelector("[aria-current=step]")!.textContent).toContain("Стратег"); expect(button("Зібрати план")).toBeUndefined();
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); }); expect(host.textContent).toContain("Дроби на кухні"); expect(host.textContent).toContain("https://youtu.be/TEST0000001");
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); }); expect(calls).toHaveLength(3);
});
it("moves a topic and says it is moved", async () => {
  await show({ latest: run() }, { latest: run({ taken: ["topic:0"] }) }); await act(async () => { button("Додати в «Теми»")!.click(); });
  expect(JSON.parse(calls[1]!.init!.body as string)).toEqual({ run: ID, item: "topic", index: 0 }); expect(host.textContent).toContain("Перенесено"); expect(button("Додати в «Теми»")).toBeUndefined();
});
it("says plainly when a plan was not checked or was not finished", async () => {
  await show({ latest: run({ state: "failed", plan: null, error: "money" }), previous: run({ check: "none", report: "" }) });
  expect(host.textContent).toContain("закінчилися гроші"); expect(host.textContent).toContain("Не перевірено");
});
