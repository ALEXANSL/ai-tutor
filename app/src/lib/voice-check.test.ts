import { expect, it } from "vitest";
import { checkVoice } from "./voice-check";

const text = "Привіт! Це ШІ-Репетитор. На каналі з'явилося чотирнадцять нових уроків із географії та історії.";

it("passes a clean recording heard with small spelling and ending differences", () => {
  const r = checkVoice(text, "Привіт, це ШІ репетитор. На каналі зявилося чотирнадцять нових уроків з географії та історії.", 7);
  expect(r.ok).toBe(true);
});
it("flags skipped or garbled words", () => {
  const r = checkVoice(text, "Привіт, це. На каналі уроків.", 7);
  expect(r.ok).toBe(false);
  expect(r.problems[0]).toMatch(/слів тексту/);
});
it("flags invented or repeated words", () => {
  const r = checkVoice("Сонячна система.", "Сонячна система сонячна система і ще багато різних слів яких немає в тексті зовсім", 2);
  expect(r.problems).toContain("у записі зайві слова");
});
it("flags a recording with long silences", () => {
  const r = checkVoice(text, text, 30);
  expect(r.ok).toBe(false);
  expect(r.problems.join()).toMatch(/задовгий/);
});
