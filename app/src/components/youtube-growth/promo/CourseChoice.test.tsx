// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CourseIdea, CourseRun } from "@/lib/youtube-growth/contracts";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { CourseChoice } from "./CourseChoice";

const ID = "11111111-1111-4111-8111-111111111111";
const idea: CourseIdea = { title: "Власний сайт за вечір", skill: "s", audience: "Майстер", outcome: "Сайт", example: "e", tool: "Claude Free", modules: ["a", "b", "c", "d", "e"], gap: "g", why: "w", order: "o", risk: "r", source: "https://example.org/" };
const run = (over: Partial<CourseRun> = {}): CourseRun => ({ id: ID, state: "ready", step: "review", at: "2026-12-29T13:00:00.000Z", wishes: "", spentUsd: 0.5, skill: "2", models: [], sources: [], check: "passed", report: "", remarks: [], taken: [], error: null, price: { moduleUsd: 5.8, modules: 18 }, plan: { summary: "", ideas: [idea, { ...idea, title: "Команда помічників", modules: ["a", "b", "c", "d"], source: null }] }, ...over });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, answers: unknown[], calls: { path: string; init?: RequestInit }[];
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent!.includes(text));
const show = (...a: unknown[]) => { answers = a; return act(async () => root.render(<CourseChoice when={x => x} />)); };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("requestAnimationFrame", () => 0); calls = []; push.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => { calls.push({ path, init }); return { ok: true, status: 200, json: async () => ({ data: answers.length > 1 ? answers.shift() : answers[0] }) }; }));
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("starts only from the button that names the price", async () => {
  await show({ skill: "2", latest: null, previous: null }, { skill: "2", latest: run({ state: "working", step: "strategy", plan: null, price: null, check: null }), previous: null });
  expect(calls.map(c => c.init?.method)).toEqual([undefined]); await act(async () => { button("Порівняти курси · близько 0,5–1 $")!.click(); });
  expect(calls[1]).toMatchObject({ path: "/api/parent/youtube-growth/adult/promo/courses", init: { method: "POST" } }); expect(host.querySelector("[aria-current=step]")!.textContent).toContain("Продакт"); expect(host.textContent).not.toContain("undefined"); expect(host.querySelectorAll("ol li")).toHaveLength(3);
});
it("shows the counted price and marks a subject without a source", async () => {
  await show({ skill: "2", latest: run(), previous: null });
  expect(host.textContent).toContain("5 модулів по 20–28 хвилин · орієнтовно 29 $"); expect(host.textContent).toContain("4 модулі по 20–28 хвилин · орієнтовно 24 $"); expect(host.textContent!.match(/Без джерела/g)).toHaveLength(1);
});
it("opens the draft in the Studio", async () => {
  await show({ skill: "2", latest: run({ taken: ["course:1"] }), previous: null }, { href: "/parent/studio/new?draft=x" }); expect(button("Відкрити чернетку")).toBeDefined();
  await act(async () => { button("Створити чернетку курсу")!.click(); });
  expect(calls[1]!.path).toBe("/api/parent/youtube-growth/adult/promo/courses/draft"); expect(JSON.parse(calls[1]!.init!.body as string)).toEqual({ run: ID, index: 0 }); expect(push).toHaveBeenCalledWith("/parent/studio/new?draft=x");
});
