import { expect, it } from "vitest";
import { activeRules, cleanRules, openSteps } from "./rules";
import { homeworkFixture } from "@/server/homework/__fixtures__/work";

it("is off by default, inherits per field, lets «no» win and pauses for one day", () => {
  expect(activeRules(cleanRules(null), "math", "2027-01-11")).toEqual([]);
  const rules = cleanRules({ all: { lesson: true, explain: true, unknown: true, mission: "yes" }, subjects: { math: { lesson: false, attempt: true }, art: { other: 1 } }, offOn: "2027-01-12" });
  expect(rules).toEqual({ all: { lesson: true, explain: true }, subjects: { math: { lesson: false, attempt: true } }, offOn: "2027-01-12" });
  expect(activeRules(rules, "math", "2027-01-11")).toEqual(["explain", "attempt"]);
  expect(activeRules(rules, "history", "2027-01-11")).toEqual(["lesson", "explain"]);
  expect(activeRules(rules, "math", "2027-01-12")).toEqual([]);
});

it("counts only answered steps and asks for the explanation before an attempt", () => {
  const turn = homeworkFixture().turns[0]!;
  const names = (intents: { intent: "explain" | "check" | "make"; answer: string | null }[]) => openSteps({ attempt: true }, { turns: intents.map(item => ({ ...turn, ...item })) }).map(step => step.rule);
  expect(openSteps({ attempt: true }, null).map(step => step.rule)).toEqual(["explain", "attempt"]);
  expect(names([{ intent: "explain", answer: null }])).toEqual(["explain", "attempt"]);
  expect(names([{ intent: "explain", answer: "так" }])).toEqual(["attempt"]);
  expect(names([{ intent: "explain", answer: "так" }, { intent: "check", answer: "майже" }])).toEqual([]);
  expect(names([{ intent: "make", answer: "готово" }])).toEqual([]);
});
