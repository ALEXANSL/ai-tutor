import { expect, it } from "vitest";
import { MAX_DECISIONS, StalePlanError, addDecision, conclusionOf, correctDecision, currentDecisions, devPlanPrompt, forgetDecision, forgetStatement, newSession, roundPrompt, sessionMarkdown, summaryPrompt, withdrawDecision } from "./brainstorm";
import { fragmentsOf } from "./brainstorm-search";

const now = "2026-12-20T10:00:00Z";
const empty = newSession("s", "Який формат?", 3, now);

it("records a repeated request once and keeps a cancelled decision in history", () => {
  const one = addDecision(empty, { id: "1", text: " Коротко " }, now);
  expect(addDecision(one, { id: "1", text: "Коротко" }, now)).toBe(one);
  const accepted = addDecision(one, { id: "2", text: "Порада", from: "x" }, now);
  expect(addDecision(accepted, { id: "3", text: "Порада", from: "x" }, now)).toBe(accepted);
  const cancelled = withdrawDecision(one, "1", "2026-12-21T10:00:00Z");
  expect(cancelled.decisions).toEqual([{ id: "1", text: "Коротко", at: now, withdrawnAt: "2026-12-21T10:00:00Z" }]);
  expect(withdrawDecision(cancelled, "1", "2026-12-22T10:00:00Z").decisions).toEqual(cancelled.decisions);
  expect(currentDecisions(cancelled)).toEqual([]);
  expect(() => withdrawDecision(one, "zzz", now)).toThrow("не знайдено");
});
it("refuses a decision past the limit instead of dropping an old one", () => {
  const full = { ...empty, decisions: Array.from({ length: MAX_DECISIONS }, (_, i) => ({ id: `${i}`, text: "x", at: now })) };
  expect(() => addDecision(full, { id: "new", text: "ще" }, now)).toThrow();
});
it("gives the AIs, the record and the search only decisions in force", () => {
  const s = withdrawDecision(addDecision(addDecision(empty, { id: "1", text: "Модулі по 15 хвилин" }, now), { id: "2", text: "Стара ідея" }, now), "2", now);
  for (const text of [roundPrompt(s, "claude", 1), summaryPrompt(s), sessionMarkdown(s), JSON.stringify(fragmentsOf(s))]) {
    expect(text).toContain("Модулі по 15 хвилин");
    expect(text).not.toContain("Стара ідея");
  }
  expect(roundPrompt(empty, "claude", 1)).not.toContain("Чинні рішення");
});

const later = "2026-12-22T10:00:00Z";
const summary = { verdict: "Висновок", agreed: ["Згода"], nextSteps: ["Крок"], disagreements: ["Розбіжність"], model: "test", costUsd: 0 };

it("replaces the wording, keeps the old one in history and refuses an outdated screen", () => {
  const one = addDecision(empty, { id: "1", text: "По 15 хвилин", from: "x" }, now);
  const two = correctDecision(one, "1", " По 20 хвилин ", 1, later);
  expect(two.decisions).toEqual([{ id: "1", text: "По 20 хвилин", at: later, from: "x", versions: [{ text: "По 15 хвилин", at: now }] }]);
  expect(correctDecision(two, "1", "По 20 хвилин", 1, later)).toBe(two);
  expect(() => correctDecision(two, "1", "По 30 хвилин", 1, later)).toThrow(StalePlanError);
  expect(() => correctDecision(withdrawDecision(two, "1", later), "1", "По 30 хвилин", 3, later)).toThrow(StalePlanError);
  expect(roundPrompt(two, "claude", 1)).not.toContain("По 15 хвилин");
  // The advice he accepted is still the same advice.
  expect(addDecision(two, { id: "2", text: "По 15 хвилин", from: "x" }, later)).toBe(two);
});
it("erases a forgotten decision for good, with its wordings and the advice behind it", () => {
  const s = { ...correctDecision(addDecision(empty, { id: "1", text: "Згода", from: "x" }, now), "1", "Своє", 1, later), summary };
  const gone = forgetDecision(s, "1");
  expect(gone.decisions).toEqual([]);
  expect(JSON.stringify(gone)).not.toContain("Своє");
  expect(addDecision(gone, { id: "1", text: "Своє" }, later)).toBe(gone);
  expect(JSON.stringify(fragmentsOf(gone))).not.toContain("Згода");
  expect(forgetDecision(gone, "1")).toBe(gone);
});
it("keeps a forgotten statement out of the search, the plan and later discussions, also after a new summary", () => {
  const gone = forgetStatement(forgetStatement({ ...empty, summary }, "Висновок"), "Крок");
  const again = { ...gone, summary: { ...summary, nextSteps: ["Інше", "Крок"] } };
  expect(fragmentsOf(again).map(f => f.text)).toEqual(["Згода", "Інше", "Розбіжність"]);
  expect(devPlanPrompt(again)).not.toMatch(/Висновок|"Крок"/);
  expect(conclusionOf(again)).toBe("—");
  expect(forgetStatement(again, "Крок")).toBe(again);
  expect(() => forgetStatement(again, "Чуже")).toThrow();
});
it("tells the AIs the decisions of earlier discussions, newest first", () => {
  const s = { ...empty, earlierDecisions: ["Новіше", "Старіше"] };
  for (const text of [roundPrompt(s, "claude", 1), summaryPrompt(s), devPlanPrompt(s)]) expect(text).toContain("- Новіше\n- Старіше");
});
