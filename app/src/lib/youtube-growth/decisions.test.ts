import { describe, expect, it } from "vitest";
import { doubts, lowReach, mayEdit, mayGo, titleCheck } from "./decisions";

describe("the steps of a decision (G3)", () => {
  it("can't skip a look at YouTube, and ends for good", () => {
    expect(["draft", "in_review", "approved", "observed", "evaluated"].map((s, i, all) => mayGo(s as never, (all[i + 1] ?? "closed") as never))).toEqual([true, true, true, true, true]);
    for (const [from, to] of [["draft", "approved"], ["approved", "evaluated"], ["approved", "rejected"], ["observed", "draft"], ["closed", "draft"], ["rejected", "draft"], ["in_review", "plan"], ["deferred", "in_review"]]) expect(mayGo(from as never, to as never), `${from} ${to}`).toBe(false);
    expect([mayEdit("approved"), mayEdit("observed")]).toEqual([true, false]);
  });
  it("names what the numbers can't prove (Q18)", () => {
    expect(doubts(false, { fewData: false })).toEqual([]);
    expect(doubts(true, { fewData: true })).toHaveLength(2);
  });
});
it("starts exactly at 1000 impressions and strictly below 1% (Q13)", () => {
  expect([[999, 0.99], [1000, 0.99], [1000, 1], [5000, 0], [null, 0.1], [5000, null]].map(([impressions, ctr]) => lowReach({ impressions: impressions!, ctr: ctr! }))).toEqual([false, true, false, true, false, false]);
});
describe("a title", () => {
  it("is stopped by the rules of public texts", () => {
    expect(titleCheck("Урок 5. Площа круга", "Площа круга", [], false).problem).toMatch(/номер уроку/);
    expect(titleCheck("Prompt basics", "", [], true).problem).toBeNull();
    expect(titleCheck("Площа круга за 5 хвилин", "Площа круга", [], false)).toEqual({ problem: null, hints: [] });
  });
  it("gets a hint about a lost module number, a copy, its length and a promise", () => {
    expect(titleCheck("Перша розмова", "Модуль 1. Перша розмова", [], true).hints).toEqual([expect.stringContaining("номер модуля 1")]);
    expect(titleCheck("площа  круга!", "Площа круга", ["Площа круга"], false).hints).toHaveLength(2);
    expect(titleCheck("Вивчи дроби на 100% і без жодної помилки вже за один вечір разом із нами", "", [], false).hints).toHaveLength(2);
  });
});
