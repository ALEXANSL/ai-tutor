import { describe, expect, it } from "vitest";
import { continueWith, newSession, type BrainstormSession } from "./brainstorm";
import { chatItems, roundDelay, roundPrice, spokenGist } from "./jarvis-chat";

const at = "2026-12-24T18:00:00.000Z";
const base = newSession("id", "Як назвати курс?", 5, at);
const turn = (round: number, speaker: "claude" | "gpt" | "gemini", position: string) => ({ round, speaker, text: `${position} докладно`, position, at });
const summary = { verdict: "Назвати коротко.", agreed: [], disagreements: [], nextSteps: ["Перевірити назву"], model: "m", costUsd: 0 };
const plan = { goal: "Новий курс", tasks: [], needsAlex: ["Купити домен?", "Який день?"], notes: "", createdAt: at, drafter: "", reviewer: "", costUsd: 0, critique: [{ by: "gemini", verdict: "approve", summary: "", findings: [] }] } as unknown as BrainstormSession["devPlan"];

describe("the conversation", () => {
  it("keeps the order: question, round, conclusion reopened by a message, that message, next round", () => {
    const done: BrainstormSession = { ...base, round: 1, state: "consensus", messages: [turn(1, "claude", "А")], summary };
    const next = continueWith(done, "А якщо довше?", 2, at);
    expect(next.summary).toBeUndefined();
    const items = chatItems({ ...next, messages: [...next.messages, turn(2, "gpt", "Б")] });
    expect(items.map(i => i.kind)).toEqual(["me", "round", "past", "me", "round"]);
    expect(items[2]).toMatchObject({ verdict: "Назвати коротко." });
  });
  it("adds no reopened conclusion when there was none", () => {
    expect(continueWith({ ...base, state: "paused" }, "Далі", 1, at)).not.toHaveProperty("pastSummaries");
  });
});

describe("what is said aloud", () => {
  const paused: BrainstormSession = { ...base, state: "paused", round: 1, messages: [turn(1, "claude", "Коротко."), turn(1, "gpt", "Довго.")] };
  it("is silent while the AIs think", () => expect(spokenGist(base)).toBe(""));
  it("asks for an opinion when there is no agreement", () => {
    expect(spokenGist(paused)).toBe("Спільної думки ще немає. Claude: Коротко. ChatGPT: Довго. Що думаєш ти?");
  });
  it("names the conclusion and only the first next step", () => {
    expect(spokenGist({ ...paused, state: "consensus", summary: { ...summary, nextSteps: ["Один", "Два"] } })).toBe("Назвати коротко. Наступний крок: Один");
  });
  it("puts a question to the parent before anything else, and stops asking once answered", () => {
    const asked: BrainstormSession = { ...paused, state: "finished", summary, devPlan: plan };
    expect(spokenGist(asked)).toContain("Потрібна твоя відповідь. Купити домен? І ще питань: 1");
    expect(spokenGist({ ...asked, planAnswers: [{ plan: at, goal: "", status: "approved", at }] })).toBe("План у роботі: Новий курс.");
  });
});

it("estimates a round from this conversation's own spend", () => {
  expect(roundPrice({ round: 0, costUsd: 0 })).toEqual([0.1, 0.25]);
  expect(roundPrice({ round: 4, costUsd: 1 })).toEqual([0.25, 0.25]);
});

it("waits once for another tab, backs off on contention and releases a new revision", () => {
  const now = Date.parse(at);
  const held = { updatedAt: at, busyUntil: new Date(now + 60000).toISOString() };
  expect(roundDelay(held, null, now)).toBe(8000);
  expect(roundDelay(held, at, now)).toBe(8000);
  expect(roundDelay({ updatedAt: at }, at, now)).toBe(8000);
  expect(roundDelay({ updatedAt: "new" }, at, now)).toBe(50);
  expect(roundDelay(held, null, now + 60000)).toBe(50);
});
