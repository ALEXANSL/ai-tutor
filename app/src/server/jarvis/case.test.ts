import { expect, it } from "vitest";
import { addDecision, correctDecision, forgetStatement, newSession, roundPrompt, withdrawDecision, type BrainstormSession } from "@/lib/brainstorm";
import { withCase } from "./case";

// Synthetic discussions only.
const day = (n: number) => `2026-12-${10 + n}T10:00:00Z`;
const room = (id: string, basedOn?: string): BrainstormSession => ({
  ...newSession(id, `Питання ${id}`, 3, day(0)),
  summary: { verdict: `Висновок ${id}`, agreed: [], disagreements: [], nextSteps: [], model: "test", costUsd: 0 },
  ...(basedOn ? { basedOn: { id: basedOn, title: basedOn, verdict: "Знімок" } } : {}),
});
const load = (...rooms: BrainstormSession[]) => async (id: string) => rooms.find(r => r.id === id) ?? null;

it("gives the third discussion the decisions in force from both earlier ones, newest first", async () => {
  let a = addDecision(room("a"), { id: "1", text: "По 15 хвилин" }, day(1));
  a = addDecision(a, { id: "2", text: "Скасована ідея" }, day(1));
  a = correctDecision(withdrawDecision(a, "2", day(4)), "1", "По 20 хвилин", 1, day(3));
  const b = addDecision(room("b", "a"), { id: "3", text: "Озвучення після сценарію" }, day(2));
  const known = await withCase(room("c", "b"), load(a, b));
  expect(known.earlierDecisions).toEqual(["По 20 хвилин", "Озвучення після сценарію"]);
  const prompt = roundPrompt(known, "claude", 1);
  expect(prompt).toContain("Висновок b");
  for (const old of ["Знімок", "По 15 хвилин", "Скасована ідея"]) expect(prompt).not.toContain(old);
});
it("does not repeat a forgotten conclusion, keeps the snapshot of a deleted discussion and stops on a failed read", async () => {
  expect((await withCase(room("b", "a"), load(forgetStatement(room("a"), "Висновок a")))).basedOn!.verdict).toBe("—");
  expect((await withCase(room("b", "a"), load())).basedOn!.verdict).toBe("Знімок");
  await expect(withCase(room("b", "a"), async () => { throw new Error("db"); })).rejects.toThrow("db");
});
