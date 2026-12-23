/** Child Hub T8: rules of one practice round. Pure and for the server only: it reads the answer
 * key, so never import it into a client component. No points here (D-251), only "mastered". */

export interface QuestionKey { correctOptionId: string; hint: string; wrong: Readonly<Record<string, string>>; solution: string }
export interface RoundQuestion { questionId: string; options: readonly { id: string }[] }
export interface RoundSlot<Q extends RoundQuestion = RoundQuestion> { slotId: string; question: Q; spare?: Q }

export interface SlotState {
  onSpare: boolean;
  /** Wrong answers to the question on screen. */
  misses: number;
  revealed: boolean;
  skipped: boolean;
  attempted: boolean;
  /** Set once and never taken away. */
  mastered: boolean;
}
export type SlotStates = Readonly<Record<string, SlotState>>;

export const newSlot: SlotState = { onSpare: false, misses: 0, revealed: false, skipped: false, attempted: false, mastered: false };

const stateOf = (states: SlotStates, slotId: string) => states[slotId] ?? newSlot;

/** `review`: she looked at the solution. `open`: tried, but neither solved nor put aside yet. */
export type SlotStatus = "new" | "open" | "skipped" | "review" | "mastered";
export function slotStatus(state: SlotState = newSlot): SlotStatus {
  if (state.mastered) return "mastered";
  if (state.skipped) return "skipped";
  return state.revealed ? "review" : state.attempted ? "open" : "new";
}

export function currentQuestion<Q extends RoundQuestion>(slot: RoundSlot<Q>, state: SlotState): Q {
  return state.onSpare && slot.spare ? slot.spare : slot.question;
}

export interface AnswerResult {
  state: SlotState;
  correct: boolean;
  /** Why this option is wrong, or the worked solution once it is right. */
  explanation: string;
  hint?: string;
  /** After the second miss: offer the worked solution and a similar example. */
  offerReview: boolean;
}

/** Null when the question is not the one on screen or the option does not exist. */
export function answer(slot: RoundSlot, state: SlotState, questionId: string, optionId: string, key: QuestionKey): AnswerResult | null {
  const question = currentQuestion(slot, state);
  if (question.questionId !== questionId || !question.options.some(o => o.id === optionId)) return null;
  const correct = optionId === key.correctOptionId;
  const misses = state.misses + (correct ? 0 : 1);
  return {
    correct,
    // Repeating an answer that was just shown is practice, not mastery.
    state: { ...state, misses, skipped: false, attempted: true, mastered: state.mastered || (correct && !state.revealed) },
    explanation: correct ? key.solution : key.wrong[optionId] ?? key.hint,
    ...(!correct && misses === 1 ? { hint: key.hint } : {}),
    offerReview: !correct && misses >= 2,
  };
}

export function skip(state: SlotState): SlotState {
  return state.mastered ? state : { ...state, skipped: true };
}

/** The child asked for the worked solution. It is always available, but closes this question. */
export function reveal(state: SlotState): SlotState {
  return { ...state, revealed: true, skipped: false };
}

/** A similar question after the solution was shown. Null when there is none left. */
export function takeSpare(slot: RoundSlot, state: SlotState): SlotState | null {
  return slot.spare && state.revealed && !state.onSpare ? { ...state, onSpare: true, misses: 0, revealed: false } : null;
}

export function summary(slots: readonly RoundSlot[], states: SlotStates) {
  const all = slots.map(slot => ({ slotId: slot.slotId, ...stateOf(states, slot.slotId) }));
  return {
    total: all.length,
    attempted: all.filter(s => s.attempted).length,
    mastered: all.filter(s => s.mastered).length,
    skipped: all.filter(s => s.skipped).map(s => s.slotId),
    review: all.filter(s => s.attempted && !s.mastered).map(s => s.slotId),
  };
}

/** Whole numbers only. A skipped slot is still open, even after a wrong try, and an empty round is never passed. */
export function passed(slots: readonly RoundSlot[], states: SlotStates, percent: number) {
  const { total, attempted, mastered, skipped } = summary(slots, states);
  return total > 0 && attempted === total && skipped.length === 0 && mastered * 100 >= percent * total;
}
