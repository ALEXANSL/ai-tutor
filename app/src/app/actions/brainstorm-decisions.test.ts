import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ guard: vi.fn(), change: vi.fn(), load: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: m.guard }));
vi.mock("@/server/brainstorm/service", () => ({ change: m.change, loadSession: m.load }));
vi.mock("@/server/brainstorm/materials", () => ({}));
vi.mock("@/server/brainstorm/pr-review", () => ({}));
vi.mock("@/server/brainstorm/backlog", () => ({}));
import { newSession, type DevPlan } from "@/lib/brainstorm";
import { addIdeaAction, answerPlanAction, correctDecisionAction, forgetAction, linkDiscussionAction, setPrivateAction, recordDecisionAction, setAutoReviewAction, updateIdeaAction, withdrawDecisionAction } from "./brainstorm";

const room = "00000000-0000-4000-8000-000000000001", id = "00000000-0000-4000-8000-000000000002";
beforeEach(() => { m.guard.mockReset().mockResolvedValue({ familyId: "family" }); m.change.mockReset().mockResolvedValue({}); });

it("lets only the parent record or cancel a decision", async () => {
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(recordDecisionAction(room, { id, text: "Коротко" })).rejects.toThrow("denied");
  await expect(withdrawDecisionAction(room, id)).rejects.toThrow("denied");
  expect(m.change).not.toHaveBeenCalled();
});
it("saves in the parent's own family and changes nothing but the decisions", async () => {
  expect(await recordDecisionAction(room, { id, text: " Коротко " })).toEqual({ status: "ok" });
  const [familyId, sessionId, apply] = m.change.mock.calls[0]!;
  expect([familyId, sessionId]).toEqual(["family", room]);
  const before = newSession(room, "Питання?", 3, "2026-12-20T10:00:00Z");
  const { decisions, ...rest } = apply(before);
  expect(rest).toEqual(before);
  expect(decisions).toMatchObject([{ id, text: "Коротко" }]);
});
it("rejects malformed input and reports a failed save", async () => {
  for (const bad of [{ id: "x", text: "Коротко" }, { id, text: "  " }, { id, text: "а".repeat(2001) }, { id, text: "Коротко", from: "<b>" }]) {
    expect((await recordDecisionAction(room, bad)).status).toBe("error");
  }
  expect((await withdrawDecisionAction("x", id)).status).toBe("error");
  expect(m.change).not.toHaveBeenCalled();
  m.change.mockRejectedValue(new Error("Сесію не знайдено."));
  expect(await withdrawDecisionAction(room, id)).toEqual({ status: "error", message: "Сесію не знайдено." });
});

const createdAt = "2026-12-20T10:00:00.000Z";
const devPlan: DevPlan = { goal: "Мета", tasks: [], needsAlex: [], notes: "", drafter: "a", reviewer: "b", costUsd: 0, createdAt };
const approve = { plan: createdAt, seen: "pending", status: "approved" } as const;

it("lets only the parent answer a plan, in his own family", async () => {
  expect(await answerPlanAction(room, approve)).toEqual({ status: "ok" });
  const [familyId, sessionId, apply] = m.change.mock.calls[0]!;
  expect([familyId, sessionId]).toEqual(["family", room]);
  const before = { ...newSession(room, "Питання?", 3, createdAt), devPlan };
  const { planAnswers, ...rest } = apply(before);
  expect(rest).toEqual(before);
  expect(planAnswers).toMatchObject([{ plan: createdAt, status: "approved" }]);
  m.change.mockClear();
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(answerPlanAction(room, approve)).rejects.toThrow("denied");
  expect(m.change).not.toHaveBeenCalled();
});
it("rejects a malformed answer and marks an outdated one", async () => {
  for (const bad of [{ ...approve, plan: "x" }, { ...approve, status: "pending" }, { ...approve, remark: "а".repeat(2001) }]) {
    expect((await answerPlanAction(room, bad as typeof approve)).status).toBe("error");
  }
  expect(m.change).not.toHaveBeenCalled();
  m.change.mockImplementation(async (_f, _s, apply) => apply({ ...newSession(room, "Питання?", 3, createdAt), devPlan: { ...devPlan, createdAt: "2026-12-21T10:00:00.000Z" } }));
  expect(await answerPlanAction(room, approve)).toMatchObject({ status: "error", stale: true });
});
it("keeps the answer when automatic review is switched", async () => {
  await setAutoReviewAction(room, false);
  const planAnswers = [{ plan: createdAt, goal: "Мета", status: "approved" as const, at: createdAt }];
  const next = m.change.mock.calls[0]![2]({ ...newSession(room, "Питання?", 3, createdAt), devPlan, planAnswers });
  expect(next).toMatchObject({ planAnswers, devPlan: { createdAt, autoReview: false } });
});
it("lets only the parent put an idea off, with a real calendar day", async () => {
  const idea = { id, text: "Нічний режим", due: "2027-01-10" };
  expect(await addIdeaAction(room, idea)).toEqual({ status: "ok" });
  expect(await updateIdeaAction(room, id, "2027-01-17")).toEqual({ status: "ok" });
  expect(await updateIdeaAction(room, id)).toEqual({ status: "ok" });
  expect(m.change.mock.calls.every(([familyId, sessionId]) => familyId === "family" && sessionId === room)).toBe(true);
  m.change.mockClear();
  expect((await addIdeaAction(room, { ...idea, due: "2027-02-31" })).status).toBe("error");
  expect((await updateIdeaAction(room, id, "завтра")).status).toBe("error");
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(addIdeaAction(room, idea)).rejects.toThrow("denied");
  await expect(updateIdeaAction(room, id)).rejects.toThrow("denied");
  expect(m.change).not.toHaveBeenCalled();
});
it("lets only the parent correct or forget, and marks an outdated screen", async () => {
  const before = { ...newSession(room, "Питання?", 3, createdAt), decisions: [{ id, text: "Старе", at: createdAt }] };
  m.change.mockImplementation(async (_f, _s, apply) => apply(before));
  expect(await correctDecisionAction(room, { id, text: "Нове", seen: 1 })).toEqual({ status: "ok" });
  expect(await correctDecisionAction(room, { id, text: "Нове", seen: 2 })).toMatchObject({ status: "error", stale: true });
  expect(await forgetAction(room, { decision: id })).toEqual({ status: "ok" });
  expect(m.change.mock.calls.every(([familyId, sessionId]) => familyId === "family" && sessionId === room)).toBe(true);
  expect((await forgetAction(room, { text: "Немає такого" })).status).toBe("error");
  m.change.mockClear();
  expect((await correctDecisionAction(room, { id, text: " ", seen: 1 })).status).toBe("error");
  expect((await forgetAction(room, { decision: id, text: "x" } as { decision: string })).status).toBe("error");
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(correctDecisionAction(room, { id, text: "Нове", seen: 1 })).rejects.toThrow("denied");
  await expect(forgetAction(room, { decision: id })).rejects.toThrow("denied");
  expect(m.change).not.toHaveBeenCalled();
});
it("links and hides discussions only for the parent and only inside the family", async () => {
  const before = newSession(room, "Питання?", 3, createdAt);
  m.load.mockResolvedValue(newSession(id, "Попереднє", 3, createdAt));
  expect(await linkDiscussionAction(room, id)).toEqual({ status: "ok" });
  expect(await m.change.mock.calls[0]![2](before)).toMatchObject({ basedOn: { id, title: "Попереднє" } });
  expect(m.load).toHaveBeenCalledWith("family", id);
  expect(await setPrivateAction(room, true)).toEqual({ status: "ok" });
  expect(m.change.mock.calls[1]![2](before)).toEqual({ ...before, private: true });
  expect(m.change.mock.calls.every(([familyId, sessionId]) => familyId === "family" && sessionId === room)).toBe(true);
  m.change.mockClear();
  expect((await linkDiscussionAction(room, "x")).status).toBe("error");
  m.guard.mockRejectedValue(new Error("denied"));
  await expect(linkDiscussionAction(room, null)).rejects.toThrow("denied");
  await expect(setPrivateAction(room, false)).rejects.toThrow("denied");
  expect(m.change).not.toHaveBeenCalled();
});
