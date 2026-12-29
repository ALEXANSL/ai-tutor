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
    { ...fact, publishedDate: "2026-12-15" },
    { ...fact, publishedDate: "2026-12-30" },
    { ...fact, facts: "Спорт", headline: "Матч" },
    { ...fact, sourceUrl: "https://user:pass@example.com/x" },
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
it("permits only a new-course selection to hold before round one", () => {
  for (const question of [
    "Чому в курсі ChatGPT не грає звук у темах 2 і 3?",
    "Онови тему модуля 3 в курсі ChatGPT",
    "Запропонуй обкладинку для курсу Claude",
    "Як виправити темну тему на сторінці курсу?",
    "Які курси вже опубліковані?",
    "Перевір тему наступного курсу на помилки",
  ]) {
    expect(teamFor(question).selection, question).toBe(false);
    expect(prepareTeam({ ...session, question }, [], today).hold).toBe(false);
  }
  for (const question of [
    "Який курс зробити першим?",
    "Який наступний курс нам робити?",
    "Які нові курси зробити?",
    "Пропрацювати тему наступного курсу",
    "Запропонуй теми наступних курсів",
    "Визначити тематику наступних курсів",
    "Обери наступний курс",
    "Обери наступний курс\nМає бути практичним",
    "Яка тема наступного курсу?",
  ]) {
    expect(teamFor(question).selection, question).toBe(true);
    expect(prepareTeam({ ...session, question }, [], today).hold).toBe(true);
  }
  const later = continueWith({ ...session, question: "Як покращити навігацію?", round: 1 }, "А ще запропонуй тему наступного курсу", 5, today);
  expect(prepareTeam(later, [], today)).toMatchObject({ selection: true, hold: false });
  expect(roundPrompt(later, "claude", 2, prepareTeam(later, [], today))).toContain("Висновки тільки як гіпотези");
});
it("stores explicit permission across selected cycles; typing the old magic phrase is not permission", () => {
  const typed = continueWith(session, "Обговорити лише гіпотези", 5, today);
  expect(prepareTeam(typed, [], today).hold).toBe(true);
  const allowed = continueWith(session, "", 5, today, true);
  expect(allowed.hypotheses).toBe(true);
  expect(allowed.pauseAt).toBe(5);
  expect(prepareTeam(allowed, [], today)).toMatchObject({ hold: false, hypotheses: true });
  const again = continueWith({ ...allowed, round: 5, state: "paused" }, "Продовжимо", 7, today);
  expect(again.pauseAt).toBe(12);
  expect(prepareTeam(again, [], today)).toMatchObject({ hold: false, hypotheses: true });
  expect(teamFor("Щось нове").team[0]?.role).toBe("Аналітик теми");
});
it("accepts ordinary dates, grouped thousands, BOM and public Trends filters; gives reasons for rejects", () => {
  const good = " \uFEFFПопит;Таблиці;25.12.2026;1 000;1\u202f200;https://trends.google.com/trends/explore?date=today%205-y&geo=UA&q=Таблиці";
  const context = { ...session, question: question + "\n" + good };
  const b = prepareTeam(context, [{ ...fact, publishedDate: "2026-12-21" }], today);
  expect(b.hold).toBe(false);
  expect(b.demands[0]).toMatchObject({ date: "2026-12-25", change: 20 });
  expect(b.facts).toHaveLength(1);
  const invalid = [good.replace("25.12.2026", "31.11.2026"), good.replace("1 000", "1 00"), good + "&secret=private"];
  const rejected = prepareTeam({ ...session, question: question + "\n" + invalid.join("\n") }, [fact], today);
  expect(rejected.hold).toBe(true);
  expect(rejected.demands).toHaveLength(0);
  expect(rejected.rejected).toBe(3);
  expect(rejected.issues.join(" ")).toContain("дата некоректна");
  expect(rejected.issues.join(" ")).toContain("попереднє число");
  expect(rejected.issues.join(" ")).toContain("безпечне публічне HTTPS");
  expect(rejected.issues.join(" ")).not.toContain("secret=private");
});
