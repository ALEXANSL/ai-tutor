import { expect, it } from "vitest";
import { reviewDueAfterEdit, type DeckReview } from "./deck-team";

const review = (patch: Partial<DeckReview> = {}) => ({ verdict: "ok", scores: new Proxy({}, { get: () => 5 }), summary: "", fixes: [], ...patch }) as unknown as DeckReview;

it("reviews an adult module until the remarks are no longer serious, at most four rounds (D-264)", () => {
  const serious = review({ verdict: "revise" });
  expect(reviewDueAfterEdit({ recheck: true, round: 2, maxRounds: 4, review: serious })).toBe(true);
  expect(reviewDueAfterEdit({ recheck: true, round: 2, maxRounds: 4, review: review() })).toBe(false);
  expect(reviewDueAfterEdit({ recheck: true, round: 4, maxRounds: 4, review: serious })).toBe(false);
});

it("keeps two rounds for every other lesson", () => {
  expect(reviewDueAfterEdit({ recheck: true, review: review() })).toBe(true);
  expect(reviewDueAfterEdit({ recheck: true, round: 2, review: review({ verdict: "revise" }) })).toBe(false);
  expect(reviewDueAfterEdit({ review: review({ verdict: "revise" }) })).toBe(false);
});
