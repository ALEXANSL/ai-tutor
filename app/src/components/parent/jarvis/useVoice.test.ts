import { expect, it } from "vitest";
import { joined } from "./Composer";
import { phrases, readingPause, voiceProblem } from "./useVoice";

it("reads in phrases, without Markdown marks", () => {
  expect(phrases("**Так.** Назвати коротко! Що думаєш ти?")).toEqual(["Так.", "Назвати коротко!", "Що думаєш ти?"]);
  expect(phrases(" ... ")).toEqual([]);
});
it("adds dictated words to the draft instead of replacing it", () => {
  expect(joined("Я думаю ", "що так")).toBe("Я думаю що так");
  expect(joined("", "що далі")).toBe("Що далі");
});
it("explains a closed microphone and stays quiet when dictation was cancelled", () => {
  expect(voiceProblem("not-allowed")).toContain("Дозволь");
  expect(voiceProblem("aborted")).toBeNull();
});
it("gives time to read a silent reply, but never holds the talk for long", () => {
  expect(readingPause("Привіт!")).toBeLessThan(1500);
  expect(readingPause("Довга відповідь. ".repeat(50))).toBe(5000);
});
