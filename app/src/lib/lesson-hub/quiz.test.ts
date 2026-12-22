import { describe, expect, it } from "vitest";
import publicRound from "../../../../docs/child-lesson-hub/fixtures/math-fractions.public.json";
import privateRound from "../../../../docs/child-lesson-hub/fixtures/math-fractions.private.json";
import { answer, currentQuestion, newSlot, passed, reveal, skip, summary, takeSpare, type QuestionKey, type RoundSlot, type SlotState } from "./quiz";

const slots = publicRound.slots as RoundSlot[];
const keys = privateRound.questions as unknown as Record<string, QuestionKey>;
const slot = slots[0]!;
const respond = (state: SlotState, right: boolean, at = slot) => {
  const { questionId, options } = currentQuestion(at, state);
  const key = keys[questionId]!;
  const id = right ? key.correctOptionId : options.find(o => o.id !== key.correctOptionId)!.id;
  return answer(at, state, questionId, id, key)!;
};
const done = { ...newSlot, attempted: true, mastered: true };
const missed = { ...newSlot, attempted: true, misses: 1 };

describe("practice round", () => {
  it("explains the chosen mistake, hints once, then masters without a penalty (Q09)", () => {
    const first = respond(newSlot, false);
    expect(first).toMatchObject({ correct: false, offerReview: false, hint: keys["mf-q1"]!.hint });
    expect(Object.values(keys["mf-q1"]!.wrong)).toContain(first.explanation);
    expect(JSON.stringify(first)).not.toContain(keys["mf-q1"]!.solution);
    const second = respond(first.state, false);
    expect(second.offerReview).toBe(true);
    expect(second.hint).toBeUndefined();
    const right = respond(second.state, true);
    expect(right.state.mastered).toBe(true);
    expect(respond(right.state, true).state.mastered).toBe(true);
    expect(respond(right.state, false).state.mastered).toBe(true);
  });

  it("does not count a memorised answer, but counts the similar question (Q10)", () => {
    const shown = reveal(respond(newSlot, false).state);
    expect(respond(shown, true).state.mastered).toBe(false);
    const spare = takeSpare(slot, shown)!;
    expect(currentQuestion(slot, spare).questionId).toBe("mf-q1s");
    expect(respond(spare, true).state.mastered).toBe(true);
    expect(takeSpare(slot, reveal(spare))).toBeNull();
    expect(takeSpare(slot, newSlot)).toBeNull();
  });

  it("keeps a skipped slot open and does not treat the skip as an attempt (Q08)", () => {
    const skipped = skip(newSlot);
    expect(skipped).toMatchObject({ skipped: true, attempted: false });
    expect(respond(skipped, true).state).toMatchObject({ skipped: false, attempted: true, mastered: true });
    expect(skip(done)).toBe(done);
  });

  it("passes 3 of 4 at 70 % but not at 80 %, and never with a skip or an empty round (Q11, Q12)", () => {
    const four = slots.slice(0, 4);
    const states = Object.fromEntries(four.map((s, i) => [s.slotId, i < 3 ? done : missed]));
    expect(passed(four, states, 70)).toBe(true);
    expect(passed(four, states, 80)).toBe(false);
    expect(summary(four, states)).toMatchObject({ total: 4, attempted: 4, mastered: 3, review: [four[3]!.slotId] });
    expect(passed(four, { ...states, [four[3]!.slotId]: skip(newSlot) }, 70)).toBe(false);
    expect(passed(four, { ...states, [four[3]!.slotId]: skip(missed) }, 70)).toBe(false);
    expect(passed([], {}, 0)).toBe(false);
  });

  it("rejects an option or question that is not on screen", () => {
    expect(answer(slot, newSlot, "mf-q1", "zzz", keys["mf-q1"]!)).toBeNull();
    expect(answer(slot, newSlot, "mf-q1s", "a", keys["mf-q1s"]!)).toBeNull();
  });

  it("works for every question and spare of the round", () => {
    for (const s of slots) {
      expect(respond(newSlot, true, s).state.mastered).toBe(true);
      expect(respond(takeSpare(s, reveal(newSlot))!, true, s).state.mastered).toBe(true);
    }
  });
});
