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
it("takes a number written in digits as heard, but not a different number", () => {
  const dates = "Спершу Херонея, триста тридцять восьмий рік. Потім Ісс, триста тридцять третій. Гавгамели, триста тридцять перший. У тисяча дев'ятсот вісімнадцятому.";
  expect(checkVoice(dates, "Спершу Херонея, 338-й рік. Потім Ісс, 333-й. Гавгамели, 331-й. У 1918-му.", 11).ok).toBe(true);
  expect(checkVoice(dates, "Спершу Херонея, 333-й рік. Потім Ісс, 331-й. Гавгамели, 338-й. У 1918-му.", 11).ok).toBe(false);
  expect(checkVoice(dates, "Спершу Херонея, 238-й рік. Потім Ісс, 233-й. Гавгамели, 231-й. У 1818-му.", 11).ok).toBe(false);
});
