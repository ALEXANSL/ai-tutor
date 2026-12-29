import { expect, it } from "vitest";
import { prepareTeam, teamFor } from "./brainstorm-team";
import {
  AGENTS,
  newSession,
  roundPrompt,
  continueWith,
  summaryPrompt,
} from "./brainstorm";

const today = "2026-12-29";
const question = "Пропрацювати тему наступного курсу";
const session = {
  ...newSession("test", question, 5, today),
  libraryIndex: "Таблиці для новачків",
};
const signal =
  "Попит;Таблиці;2026-12-25;100;120;https://research.example/series";
const input = { ...session, question: question + "\n" + signal };
const fact = {
  sourceKind: "official" as const,
  headline: "Таблиці",
  facts: "Нова функція таблиць",
  publishedDate: today,
  sourceUrl: "https://news.example/update",
};
it("passes the same dated preflight and existing material to all three participants", () => {
  const b = prepareTeam(input, [fact, fact], today);
  expect(b.hold).toBe(false);
  expect(b.facts).toHaveLength(1);
  expect(b.overlap[0]?.related).toEqual([session.libraryIndex]);
  expect(b.demands[0]?.change).toBe(20);
  for (const agent of AGENTS) {
    const text = roundPrompt(input, agent, 1, b);
    for (const value of [
      fact.facts,
      signal,
      session.libraryIndex,
      "Аналітик попиту",
      "Фактчекер",
      "твоя відповідальність",
    ])
      expect(text).toContain(value);
  }
  expect(summaryPrompt(input, b)).toContain(fact.sourceUrl);
});
it("does not confuse news, a course exchange rate or invalid data with demand", () => {
  expect(teamFor("Курс валют").market).toBe(false);
  expect(prepareTeam(session, [fact], today).hold).toBe(true);
  for (const next of [
    signal.replace(";100;", ";0;"),
    signal.replace("12-25", "11-01"),
    signal + "?secret=1",
  ]) {
    expect(
      prepareTeam(
        { ...session, question: question + "\n" + next },
        [fact],
        today,
      ).hold,
    ).toBe(true);
  }
});
it("rejects old, unrelated and future facts and respects private sessions or disabled library", () => {
  for (const f of [
    { ...fact, publishedDate: "2026-12-22" },
    { ...fact, publishedDate: "2026-12-30" },
    { ...fact, facts: "Спорт", headline: "Матч" },
    { ...fact, sourceUrl: "https://user:pass@news.example/x" },
  ]) {
    expect(prepareTeam(input, [f], today).facts).toEqual([]);
  }
  for (const s of [
    { ...input, private: true },
    { ...input, libraryIndex: undefined },
  ])
    expect(prepareTeam(s, [fact], today).facts).toEqual([]);
  expect(
    prepareTeam(input, [{ ...fact, sourceKind: "press" }], today).hold,
  ).toBe(true);
});
it("only permits one explicit hypotheses round and leaves unrelated tasks running", () => {
  const once = continueWith(session, "Обговорити лише гіпотези", 1, today);
  expect(prepareTeam(once, [], today).hold).toBe(false);
  expect(prepareTeam({ ...once, round: 1 }, [], today).hold).toBe(true);
  expect(
    prepareTeam({ ...session, question: "Як покращити навігацію?" }, [], today)
      .hold,
  ).toBe(false);
  expect(teamFor("Щось нове").team[0]?.role).toBe("Аналітик теми");
});
