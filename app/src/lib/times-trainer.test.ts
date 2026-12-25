import { describe, expect, it } from "vitest";
import { addDays, answerOptions, applyAnswers, askAgain, buildRound, emptyProgress, FACTS, learnedCount, mapName, nextState, question, ROUND_LENGTH, starLevel, trick, type TrainerProgress } from "./times-trainer";

const today = "2027-01-11";
const seeded = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const all = (box: number, due = today): TrainerProgress => ({ rounds: 1, facts: Object.fromEntries(FACTS.map(fact => [fact.key, { box, due, right: 1, wrong: 0 }])) });

describe("facts and hints", () => {
  it("has the 36 facts from 2·2 to 9·9 once each", () => {
    expect(FACTS).toHaveLength(36);
    expect(new Set(FACTS.map(fact => fact.key)).size).toBe(36);
  });
  it("every equality in every hint is true and the hint ends with the product", () => {
    for (const { a, b } of FACTS) for (const [x, y] of [[a, b], [b, a]] as const) {
      const text = trick(x, y).join(" ");
      expect(text).toContain(String(a * b));
      const steps = [...text.matchAll(/(\d+) ([·+−:]) (\d+) = (\d+)/g)];
      for (const [, l, op, r, result] of steps) {
        const [m, n] = [Number(l), Number(r)];
        expect(op === "·" ? m * n : op === "+" ? m + n : op === ":" ? m / n : m - n, text).toBe(Number(result));
      }
    }
  });
  it("offers four different answers with exactly one right", () => {
    for (const { a, b } of FACTS) for (let seed = 1; seed < 20; seed++) {
      const options = answerOptions(a, b, seeded(seed));
      expect(new Set(options).size).toBe(4);
      expect(options.filter(value => value === a * b)).toHaveLength(1);
      expect(Math.min(...options)).toBeGreaterThan(1);
    }
  });
  it("reverse questions ask for the other factor", () => {
    const seven = FACTS.find(fact => fact.key === "6x7")!;
    for (const kind of ["factor", "divide"] as const) { const q = question(seven, 4, seeded(3), kind); expect(q.a * q.answer).toBe(42); }
  });
});

describe("spaced repetition", () => {
  it("a slow right answer still lights the star; only the top box needs quick recall", () => {
    let state = nextState(undefined, { correct: true, ms: 20_000 }, today);
    expect(state.box).toBe(1);
    expect(starLevel(nextState(undefined, { correct: true, ms: 1000 }, today))).toBe("glow");
    for (let i = 0; i < 4; i++) state = nextState(state, { correct: true, ms: 20_000 }, state.due);
    expect(state.box).toBe(3);
    expect(starLevel(state)).toBe("bright");
    expect(starLevel(nextState(state, { correct: true, ms: 2000 }, state.due))).toBe("gold");
  });
  it("a mistake brings the fact back today, and a gold one does not fall to nothing", () => {
    const state = nextState({ box: 4, due: today, right: 5, wrong: 0 }, { correct: false, ms: 2000 }, today);
    expect(state).toMatchObject({ box: 1, due: today, wrong: 1 });
  });
  it("answers before the fact is due are practice only", () => {
    const state = { box: 2, due: addDays(today, 1), right: 1, wrong: 0 };
    expect(nextState(state, { correct: true, ms: 1000 }, today)).toEqual({ ...state, right: 2 });
  });
  it("only the first answer about a fact in a batch counts", () => {
    const next = applyAnswers(emptyProgress(), [{ key: "6x7", correct: false, ms: 900 }, { key: "6x7", correct: true, ms: 900 }], today, true);
    expect(next.facts["6x7"]).toMatchObject({ box: 0, right: 0, wrong: 1 });
    expect(next.rounds).toBe(1);
  });
});

describe("rounds", () => {
  it("a first round has ten different facts", () => {
    const round = buildRound(emptyProgress(), today, null, seeded(5));
    expect(round).toHaveLength(ROUND_LENGTH);
    expect(new Set(round.map(q => q.fact.key)).size).toBe(ROUND_LENGTH);
    expect(round.every(q => q.kind === "choice")).toBe(true);
  });
  it("adds no new facts while many are weak", () => {
    const facts = Object.fromEntries(FACTS.slice(0, 12).map((fact, i) => [fact.key, { box: i < 6 ? 0 : 3, due: today, right: 0, wrong: 1 }]));
    const round = buildRound({ facts, rounds: 1 }, today, null, seeded(8));
    expect(round.every(q => facts[q.fact.key])).toBe(true);
    for (const fact of FACTS.slice(0, 6)) expect(round.some(q => q.fact.key === fact.key)).toBe(true);
  });
  it("one table is filled to ten, never the same fact twice in a row", () => {
    for (let seed = 1; seed < 50; seed++) {
      const round = buildRound(emptyProgress(), today, 7, seeded(seed));
      expect(round).toHaveLength(ROUND_LENGTH);
      expect(round.every(q => q.a === 7 || q.b === 7)).toBe(true);
      round.forEach((q, i) => i && expect(q.fact.key).not.toBe(round[i - 1]!.fact.key));
    }
  });
  it("still gives a round when everything is learned and nothing is due", () => {
    expect(buildRound(all(4, "2027-02-01"), today, null, seeded(2))).toHaveLength(ROUND_LENGTH);
    expect(learnedCount(all(4))).toBe(36);
  });
  it("asks a missed fact again in an answerable way", () => {
    const again = askAgain(question(FACTS[20]!, 4, seeded(1), "divide"), seeded(1));
    expect(again).toMatchObject({ again: true, kind: "type", answer: FACTS[20]!.a * FACTS[20]!.b });
  });
});

it("the map name grows with learned facts", () => {
  expect(mapName(0)).toEqual({ name: "Перші вогники", next: [6, "Мале сузір’я"] });
  expect(mapName(35).name).toBe("Ціла галактика");
  expect(mapName(36).next).toBeNull();
});
