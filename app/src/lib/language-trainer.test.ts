import { describe, expect, it } from "vitest";
import { applyLanguage, askWordAgain, buildLanguageRound, emptyLanguage, findRule, languageQuestion, letterKeys, openRules, ruleLevel, WORDS } from "./language-trainer";
import { RULES } from "./ukr-rules";

const today = "2027-01-11";
const of = (rule: string) => WORDS.filter(word => word.rule.id === rule);
const answers = (rule: string, right: number, wrong = 0) => of(rule).slice(0, right + wrong).map((word, i) => ({ key: word.key, correct: i < right, ms: 900 }));
const word = (key: string) => WORDS.find(item => item.key === key)!;

describe("words of the spelling trainer", () => {
  it("have unique keys and the right answer among different options", () => {
    expect(new Set(WORDS.map(item => item.key)).size).toBe(WORDS.length);
    for (const item of WORDS) {
      expect(item.options.length, item.key).toBeGreaterThan(1);
      expect(new Set(item.options).size, item.key).toBe(item.options.length);
      expect(item.options, item.key).toContain(item.answer);
      expect(item.full, item.key).not.toMatch(/[[\]()=|]/);
      expect(item.key.length, item.key).toBeLessThanOrEqual(120);
      // No Latin letter that only looks Ukrainian; the declension answers are Roman numerals.
      if (item.rule.id !== "declension") expect(`${item.full}${item.options.join("")}`, item.key).not.toMatch(/[a-z]/i);
    }
  });
  it("give every rule enough words for a round", () => { for (const rule of RULES) expect(of(rule.id).length, rule.id).toBeGreaterThanOrEqual(8); });
  it("read the notation", () => {
    expect(word("apostrophe/св[]ято")).toMatchObject({ answer: "нічого", full: "свято" });
    expect(word("ne-noun/(не)правда, а вигадка").full).toBe("не правда, а вигадка");
    expect(word("compound-noun/(хліб)сіль").full).toBe("хліб-сіль");
    expect(word("doubling/щас[т]я").options).toEqual(["т", "тт"]);
    expect(WORDS.find(item => item.key.startsWith("surnames/лист для Петра"))!.full).toBe("лист для Петра Мельника");
  });
  it("can be typed from the ten keys shown", () => {
    for (const item of WORDS.filter(entry => entry.rule.keypad && entry.gap)) {
      const keys = letterKeys(item);
      expect(keys, item.key).toHaveLength(10);
      for (const letter of item.gap!) expect(keys, item.key).toContain(letter);
    }
    expect(languageQuestion(word("prefix-z/[с]казати"), true).kind).toBe("type");
    expect(languageQuestion(word("apostrophe/св[]ято"), true).kind).toBe("choice");
  });
});

describe("progress of rules", () => {
  it("grows once a day and falls after mistakes", () => {
    let progress = applyLanguage(emptyLanguage(), answers("piv", 4), today, true);
    expect(progress.rules.piv).toMatchObject({ box: 2, due: "2027-01-12", right: 4, wrong: 0 });
    progress = applyLanguage(progress, answers("piv", 4), today, true);
    expect(progress.rules.piv!.box).toBe(2);
    progress = applyLanguage(progress, answers("piv", 5), "2027-01-12", true);
    expect(ruleLevel(progress.rules.piv)).toBe("bright");
    progress = applyLanguage(progress, answers("piv", 2, 3), "2027-01-15", true);
    expect(progress.rules.piv).toMatchObject({ box: 1, due: "2027-01-15" });
    expect(progress.rounds).toBe(4);
  });
  it("does not depend on how a round was split while saving", () => {
    const all = [...answers("piv", 8), ...of("piv").slice(8, 10).map(item => ({ key: item.key, correct: false, ms: 900 }))];
    for (const start of [emptyLanguage(), applyLanguage(emptyLanguage(), answers("piv", 5), "2027-01-01", true)]) {
      const whole = applyLanguage(start, all, today, true);
      for (let cut = 1; cut < all.length; cut++) expect(applyLanguage(applyLanguage(start, all.slice(0, cut), today, false), all.slice(cut), today, true)).toEqual(whole);
      expect(applyLanguage(applyLanguage(start, all, today, false), [], today, true)).toEqual(whole);
    }
  });
  it("a round left early does not weigh on the next one", () => {
    const left = applyLanguage(emptyLanguage(), answers("piv", 0, 3), today, false, "first");
    expect(applyLanguage(left, answers("piv", 10), today, true, "second").rules.piv).toMatchObject({ box: 1, right: 10, wrong: 3 });
  });
  it("counts only the first answer about a word", () => {
    const key = of("piv")[0]!.key;
    expect(applyLanguage(emptyLanguage(), [{ key, correct: false, ms: 1 }, { key, correct: true, ms: 1 }], today, false).rules.piv).toMatchObject({ box: 0, right: 0, wrong: 1 });
  });
});

describe("rounds", () => {
  const statuses = Object.fromEntries(RULES.map(rule => [rule.card, rule.section === "adjective" || rule.section === "number" || rule.section === "pronoun" ? "ahead" as const : rule.card === "ne-noun" ? "now" as const : "past" as const]));
  it("mix ten different words of rules the class has reached", () => {
    for (let i = 0; i < 40; i++) {
      const round = buildLanguageRound(emptyLanguage(), today, null, statuses);
      expect(new Set(round.map(q => q.word.key)).size).toBe(10);
      expect(new Set(round.map(q => q.word.rule.id)).size).toBe(5);
      expect(round.every(q => statuses[q.word.rule.card] !== "ahead")).toBe(true);
      expect(round.some(q => q.word.rule.id === "ne-noun")).toBe(true);
    }
  });
  it("play a chosen rule even when it is ahead", () => {
    const round = buildLanguageRound(emptyLanguage(), today, findRule("degrees"), statuses);
    expect(round).toHaveLength(10);
    expect(round.every(q => q.word.rule.id === "degrees")).toBe(true);
  });
  it("do not add new rules while several are weak, and start with missed words", () => {
    const weak = ["apostrophe", "soft-sign", "piv", "gender"];
    const progress = weak.reduce((p, id) => applyLanguage(p, answers(id, 0, 1), today, false), emptyLanguage());
    const round = buildLanguageRound(progress, today, null, statuses);
    expect(round.every(q => weak.includes(q.word.rule.id))).toBe(true);
    for (const id of weak) expect(round.map(q => q.word.key)).toContain(of(id)[0]!.key);
  });
  it("without the diary mix only the basics and word building", () => { expect(new Set(openRules(null).map(rule => rule.section))).toEqual(new Set(["base", "word"])); });
  it("ask a missed word again as a choice", () => { expect(askWordAgain(languageQuestion(word("prefix-z/[с]казати"), true))).toMatchObject({ kind: "choice", again: true }); });
});
