import { expect, it } from "vitest";
import { answerSteps, mergeHistory, turnState, withTurn, type DialogueMessage } from "./dialogue";
const m = (id: string, author: "child" | "ai", content: string, second: number): DialogueMessage => ({ id, author, content, createdAt: `2026-12-23T10:00:${String(second).padStart(2, "0")}Z` });
const sent = { turnId: "t", text: "Поясни простіше", slide: 0, contentVersion: "v1", after: "a1" };
it("does not take an older identical question for the one just sent", () => {
  const old = [m("c1", "child", "Поясни простіше", 1), m("a1", "ai", "Так", 2)];
  expect(turnState(sent, old)).toBe("absent");
  expect(turnState(sent, [...old, m("c2", "child", " Поясни простіше ", 3)])).toBe("waiting");
  expect(turnState(sent, [...old, m("c2", "child", "Поясни простіше", 3), m("a2", "ai", "Ось", 4)])).toBe("answered");
});
it("replaces the question's temporary id and keeps the spoken reply's sound", () => {
  const audio = { audioBase64: "AA", mimeType: "audio/mpeg" };
  const shown = withTurn([], "Чому?", m("a1", "ai", "Бо", 2), audio);
  expect(withTurn(shown, "Чому?", m("a1", "ai", "Бо", 2))).toBe(shown);
  const merged = mergeHistory(shown, [m("c1", "child", "Чому?", 1), m("a1", "ai", "Бо", 2)]);
  expect(merged.map(x => x.id)).toEqual(["c1", "a1"]);
  expect(merged[1]!.audio).toEqual(audio);
});
it("keeps older messages and a turn finished while the history was read; an empty history clears all", () => {
  const shown = withTurn([m("c0", "child", "Давно", 0), m("a1", "ai", "Бо", 2)], "Ще?", m("a2", "ai", "Так", 5));
  expect(mergeHistory(shown, [m("a1", "ai", "Бо", 2)]).map(x => x.id)).toEqual(["c0", "a1", "local:a2", "a2"]);
  expect(mergeHistory(shown, [])).toEqual([]);
});
it("cuts a long answer only between paragraphs and loses nothing", () => {
  const formula = "$$\na = b\n\nc = d\n$$", text = ["А".repeat(400), formula, "Б".repeat(400), "## Далі", "В".repeat(400)].join("\n\n");
  const steps = answerSteps(text);
  expect(steps.length).toBeGreaterThan(1);
  expect(steps.join("\n\n")).toBe(text);
  expect(steps.some(step => step.includes(formula))).toBe(true);
  expect(steps.every(step => !step.endsWith("## Далі"))).toBe(true);
  expect(answerSteps("Коротко.\n\nТак.")).toEqual(["Коротко.\n\nТак."]);
});
