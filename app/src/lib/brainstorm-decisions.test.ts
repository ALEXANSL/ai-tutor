import { expect, it } from "vitest";
import { MAX_DECISIONS, addDecision, currentDecisions, newSession, roundPrompt, sessionMarkdown, summaryPrompt, withdrawDecision } from "./brainstorm";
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
