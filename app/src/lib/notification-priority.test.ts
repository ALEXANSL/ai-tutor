import { expect, it } from "vitest";
import { badgeCount, NEEDS_DECISION_FILTER, needsDecision } from "./notification-priority";

it("counts only urgent events and the ones that ask the parent to act", () => {
  expect(needsDecision({ type: "provider_fallback", severity: "normal" })).toBe(false);
  expect(needsDecision({ type: "nickname_changed", severity: "normal" })).toBe(false);
  expect(needsDecision({ type: "lesson_block_needs_review", severity: "normal" })).toBe(false);
  expect(needsDecision({ type: "budget_state", severity: "normal" })).toBe(true);
  expect(needsDecision({ type: "anything", severity: "urgent" })).toBe(true);
  expect(NEEDS_DECISION_FILTER).toContain("severity.eq.urgent");
});

it("caps the badge so it never shows a four-digit number", () => {
  expect(badgeCount(3)).toBe("3");
  expect(badgeCount(4440)).toBe("99+");
});
