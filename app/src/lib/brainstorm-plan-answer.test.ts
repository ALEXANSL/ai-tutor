import { expect, it } from "vitest";
import { StalePlanError, addDecision, answerPlan, devPlanPrompt, newSession, planAnswer, type BrainstormSession, type DevPlan } from "./brainstorm";

const v1 = "2026-12-20T10:00:00.000Z", v2 = "2026-12-21T10:00:00.000Z", now = "2026-12-22T10:00:00.000Z";
const plan = (createdAt: string): DevPlan => ({ goal: `Мета ${createdAt}`, tasks: [], needsAlex: [], notes: "", drafter: "a", reviewer: "b", costUsd: 0, createdAt });
const s: BrainstormSession = { ...newSession("s", "Питання?", 3, v1), devPlan: plan(v1) };
const approve = { plan: v1, seen: "pending", status: "approved" } as const;

it("answers the current version and returns the same answer to a repeat", () => {
  const approved = answerPlan(s, approve, now);
  expect(planAnswer(approved)).toEqual({ plan: v1, goal: `Мета ${v1}`, status: "approved", at: now });
  expect(answerPlan(approved, approve, "2026-12-23T10:00:00.000Z")).toBe(approved);
});
it("refuses a version that is no longer current", () => {
  expect(() => answerPlan({ ...s, devPlan: plan(v2) }, approve, now)).toThrow(StalePlanError);
  expect(() => answerPlan({ ...s, devPlan: undefined }, approve, now)).toThrow(StalePlanError);
});
it("never overwrites an answer he has not seen, but lets him change his own", () => {
  const approved = answerPlan(s, approve, now);
  const back = { plan: v1, status: "returned", remark: " Менше задач " } as const;
  expect(() => answerPlan(approved, { ...back, seen: "pending" }, now)).toThrow("«Погоджено»");
  const returned = answerPlan(approved, { ...back, seen: "approved" }, now);
  expect(returned.planAnswers).toMatchObject([{ status: "returned", remark: "Менше задач" }]);
  expect(answerPlan(returned, { ...approve, seen: "returned" }, now).planAnswers).toEqual([{ plan: v1, goal: `Мета ${v1}`, status: "approved", at: now }]);
});
it("needs a remark to return a plan", () => {
  expect(() => answerPlan(s, { plan: v1, seen: "pending", status: "returned", remark: "  " }, now)).toThrow("що змінити");
});
it("gives the next version his remark and decisions; a new version waits for its own answer", () => {
  const returned = answerPlan(addDecision(s, { id: "d", text: "Без реклами" }, now), { plan: v1, seen: "pending", status: "returned", remark: "Менше задач" }, now);
  const prompt = devPlanPrompt(returned);
  for (const part of ["Без реклами", "Менше задач", `Мета ${v1}`]) expect(prompt).toContain(part);
  expect(devPlanPrompt(answerPlan(s, approve, now))).not.toContain("повернув");
  const remade = { ...returned, devPlan: plan(v2) };
  expect(planAnswer(remade)).toBeUndefined();
  expect(answerPlan(remade, { ...approve, plan: v2 }, now).planAnswers).toHaveLength(2);
});
