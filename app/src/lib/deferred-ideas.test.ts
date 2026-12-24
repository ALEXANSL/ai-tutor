import { expect, it } from "vitest";
import { newSession } from "./brainstorm";
import { addDays, addIdea, openIdeas, returned, updateIdea, waitingItems as waiting, type WaitingRow } from "./deferred-ideas";

const zone = "Europe/Helsinki";
const waitingItems = (rows: WaitingRow[], today: string) => waiting(rows, today, zone);
const now = "2026-12-20T10:00:00.000Z";
const s = newSession("s", "Питання?", 3, now);
const idea = { id: "i", text: " Нічний режим ", reason: " Спершу курс ", due: "2027-01-10" };
const kept = addIdea(s, idea, now);

it("keeps an idea once and in his own words", () => {
  expect(openIdeas(kept)).toEqual([{ id: "i", text: "Нічний режим", reason: "Спершу курс", due: "2027-01-10", at: now }]);
  expect(addIdea(kept, idea, now)).toBe(kept);
});
it("moves or closes a reminder; a closed idea cannot come back", () => {
  expect(openIdeas(updateIdea(kept, "i", "2027-02-01", now))[0]!.due).toBe("2027-02-01");
  const closed = updateIdea(kept, "i", undefined, now);
  expect(openIdeas(closed)).toEqual([]);
  expect(updateIdea(closed, "i", undefined, now)).toBe(closed);
  expect(addIdea(closed, idea, now)).toBe(closed);
  expect(() => updateIdea(closed, "i", "2027-02-01", now)).toThrow("вже закрито");
  expect(() => updateIdea(s, "i", undefined, now)).toThrow("не знайдено");
});
it("adds days across a month and a year", () => {
  expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
});

const row = (changes: Partial<WaitingRow>): WaitingRow => ({ id: "r", title: "Тема", archived: false, plan: null, answers: null, ideas: null, ...changes });
const plan = { createdAt: now, goal: "Мета" };
it("reminds of an idea from its day on, also from an archived discussion", () => {
  const rows = [row({ archived: true, ideas: kept.ideas! })];
  expect(waitingItems(rows, "2027-01-09")).toEqual([]);
  for (const day of ["2027-01-10", "2027-03-01"]) expect(waitingItems(rows, day)).toMatchObject([{ kind: "idea", reason: "Спершу курс", since: "2027-01-10" }]);
  expect(waitingItems([row({ ideas: updateIdea(kept, "i", undefined, now).ideas! })], "2027-03-01")).toEqual([]);
});
it("counts a plan until that version is answered", () => {
  const answer = { plan: now, goal: "Мета", status: "deferred" as const, at: now };
  expect(waitingItems([row({ plan })], "2026-12-20")).toMatchObject([{ kind: "plan", text: "Мета" }]);
  expect(waitingItems([row({ plan, answers: [answer] })], "2026-12-20")).toEqual([]);
  expect(waitingItems([row({ plan: { ...plan, createdAt: "2026-12-21T10:00:00.000Z" }, answers: [answer] })], "2026-12-21")).toHaveLength(1);
  expect(waitingItems([row({ plan, archived: true })], "2026-12-20")).toEqual([]);
});
it("comes back once when the plan it waits for is approved, or on its day at the latest", () => {
  const waits = addIdea(s, { ...idea, after: "plan" }, now);
  const [i] = waits.ideas!;
  const answer = (status: "approved" | "returned", at: string) => [{ plan: now, goal: "Мета", status, at }];
  const today = "2026-12-23";
  expect(returned(i!, null, today, zone)).toBeNull();
  expect(returned(i!, answer("returned", "2026-12-22T10:00:00.000Z"), today, zone)).toBeNull();
  // An approval given before the idea was put off is not news.
  expect(returned(i!, answer("approved", "2026-12-19T10:00:00.000Z"), today, zone)).toBeNull();
  const approved = answer("approved", "2026-12-22T22:30:00.000Z");
  expect(returned(i!, approved, today, zone)).toEqual({ since: "2026-12-23", plan: true });
  expect(waitingItems([row({ ideas: waits.ideas!, answers: approved })], today)).toMatchObject([{ kind: "idea", planApproved: true, since: "2026-12-23" }]);
  expect(returned(i!, null, "2027-01-10", zone)).toEqual({ since: "2027-01-10", plan: false });
  const moved = updateIdea({ ...waits, planAnswers: approved }, "i", "2027-01-20", now);
  expect(returned(moved.ideas![0]!, approved, today, zone)).toBeNull();
  // Moved before the approval, it still waits for the plan.
  expect(updateIdea(waits, "i", "2027-01-20", now).ideas![0]!.after).toBe("plan");
});
