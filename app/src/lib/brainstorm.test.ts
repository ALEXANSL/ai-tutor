import { describe, expect, it } from "vitest";
import { afterRound, clampRounds, continueWith, newSession, reachedConsensus, roundPrompt, transcript, type BrainstormMessage } from "./brainstorm";

const now = "2026-12-03T20:00:00.000Z";
const turn = (round: number, speaker: "claude" | "gpt" | "gemini", agree = false, extra: Partial<BrainstormMessage> = {}): BrainstormMessage =>
  ({ round, speaker, text: `${speaker} r${round}`, position: "p", agree, consensus: agree ? "так" : "", costUsd: 0.05, at: now, ...extra });
const all = (round: number, agree = false) => [turn(round, "claude", agree), turn(round, "gpt", agree), turn(round, "gemini", agree)];

describe("brainstorm rules (D-152)", () => {
  it("clamps rounds per cycle to 1..10, default 5", () => {
    expect(clampRounds(0)).toBe(1);
    expect(clampRounds(50)).toBe(10);
    expect(clampRounds("abc")).toBe(5);
    expect(newSession("x", "  Питання ", 5, now)).toMatchObject({ question: "Питання", state: "running", round: 0, pauseAt: 5 });
  });

  it("keeps running until the cycle ends, then pauses for Alex", () => {
    let s = newSession("x", "q", 2, now);
    s = afterRound(s, 1, all(1), 0.15);
    expect(s.state).toBe("running");
    s = afterRound(s, 2, all(2), 0.15);
    expect(s.state).toBe("paused");
    expect(s.costUsd).toBeCloseTo(0.3);
    expect(s.messages).toHaveLength(6);
  });

  it("stops early on consensus, but never in the opening round", () => {
    let s = newSession("x", "q", 5, now);
    s = afterRound(s, 1, all(1, true), 0.15);
    expect(s.state).toBe("running");
    s = afterRound(s, 2, all(2, true), 0.15);
    expect(s.state).toBe("consensus");
  });

  it("needs all three to agree, and a failed turn is not agreement", () => {
    const two = [turn(2, "claude", true), turn(2, "gpt", true), turn(2, "gemini", true, { error: "down", text: "" })];
    expect(reachedConsensus(two, 2)).toBe(false);
    expect(reachedConsensus([turn(3, "claude", true), turn(3, "gpt", false), turn(3, "gemini", true)], 3)).toBe(false);
  });

  it("pauses at the session cost cap, and continuing raises the cap", () => {
    let s = newSession("x", "q", 5, now);
    s = afterRound(s, 1, all(1), 3.2);
    expect(s.state).toBe("paused");
    expect(s.note).toMatch(/ліміт/);
    s = continueWith(s, "", 3, now);
    expect(s).toMatchObject({ state: "running", pauseAt: 4, costCapUsd: 6 });
  });

  it("pauses when no AI answered", () => {
    const failed = all(1).map(t => ({ ...t, error: "x", costUsd: 0 }));
    expect(afterRound(newSession("x", "q", 5, now), 1, failed, 0).state).toBe("paused");
  });

  it("adds Alex's comment to the discussion and tells the next round about it", () => {
    let s = afterRound(newSession("x", "Як?", 1, now), 1, all(1), 0.1);
    s = continueWith(s, "Дешевше, будь ласка", 2, now);
    expect(s.messages.at(-1)).toMatchObject({ speaker: "alex", round: 1, text: "Дешевше, будь ласка" });
    expect(transcript(s)).toContain("Коментар Алекса (після раунду 1)");
    const prompt = roundPrompt(s, "gemini", 2);
    expect(prompt).toContain("Ти — Gemini. Інші учасники: Claude і ChatGPT.");
    expect(prompt).toContain("Алекс щойно написав: «Дешевше, будь ласка»");
    expect(roundPrompt(newSession("x", "Як?", 1, now), "claude", 1)).toContain("перший раунд");
  });

  it("an empty comment adds nothing, and continuing clears the old summary", () => {
    const s = { ...afterRound(newSession("x", "q", 1, now), 1, all(1), 0.1), summary: { verdict: "v", agreed: [], disagreements: [], nextSteps: [], model: "m", costUsd: 0 } };
    const next = continueWith(s, "   ", 2, now);
    expect(next.messages).toHaveLength(3);
    expect(next.summary).toBeUndefined();
  });
});
