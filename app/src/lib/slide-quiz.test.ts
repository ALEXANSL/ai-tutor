import { describe, expect, it } from "vitest";
import { cleanQuiz, namedLetters, quizFixes, settleQuizzes } from "./slide-quiz";
import { promisedVisualFixes, asksForWriting } from "./promised-visuals";

const ask = { options: ["75°", "180°", "90°"], correct: 2, reveal: false };
describe("answer options (D-267)", () => {
  it("takes the letters an author typed off the options, but not a word that only looks like one", () => {
    expect(cleanQuiz({ options: ["А) 75°", "Б) 180°"], correct: 2, reveal: false })).toEqual({ options: ["75°", "180°"], correct: 2, reveal: false });
    expect(cleanQuiz({ options: ["А. Ейнштейн", "Ньютон"], correct: 1, reveal: false })!.options[0]).toBe("А. Ейнштейн");
    expect(cleanQuiz({ options: ["В. Стус", "А. Малишко"], correct: 1, reveal: false })!.options).toEqual(["В. Стус", "А. Малишко"]);
    expect(cleanQuiz({ options: ["1 : 2", "2 : 1"], correct: 1, reveal: false })!.options).toEqual(["1 : 2", "2 : 1"]);
    expect(cleanQuiz({ options: ["один"], correct: 1, reveal: false })).toBeUndefined();
    // An empty option is left out and the number moves with its text.
    expect(cleanQuiz({ options: ["", "так", "ні"], correct: 3, reveal: true })).toEqual({ options: ["так", "ні"], correct: 2, reveal: true });
  });
  it("keeps the order of the question on the answer slide and corrects the letter in every wording", () => {
    for (const [said, right] of [["Правильна відповідь — А, сто вісімдесят.", "Правильна відповідь — Б, сто вісімдесят."], ["Так, це варіант В.", "Так, це варіант Б."], ["Правильно — А!", "Правильно — Б!"], ["Відповідь: В", "Відповідь: Б"], ["Правильний варіант — А. Далі.", "Правильний варіант — Б. Далі."], ["Правильно — варіант В.", "Правильно — варіант Б."], ["Правильна відповідь В: сто.", "Правильна відповідь Б: сто."], ["Так, правильний варіант — В.", "Так, правильний варіант — Б."]])
      expect(settleQuizzes([{ narration: "?", quiz: ask }, { narration: said, quiz: { options: ["180°", "75°", "90°"], correct: 1, reveal: true } }])[1]).toMatchObject({ narration: right, quiz: { options: ask.options, correct: 2 } });
  });
  it("never touches other words and letters", () => {
    const narration = "Правильна відповідь — Б. Варіант А — інше число. Правильно а тепер далі. В Афінах інакше.";
    expect(settleQuizzes([{ quiz: ask }, { narration, quiz: { ...ask, reveal: true } }])[1]!.narration).toBe(narration);
  });
  it("names what it cannot correct: two different answers, a lost answer, a letter that is not there", () => {
    const other = { ...ask, correct: 1, reveal: true };
    expect(quizFixes([{ quiz: ask }, { quiz: other }])[0]).toMatchObject({ slide: 2, problem: expect.stringContaining("«180°», а у відповіді «75°»") });
    expect(quizFixes(settleQuizzes([{ quiz: ask }, { quiz: { options: ["100°", "180°", "200°"], correct: 2, reveal: true } }]))[0]).toMatchObject({ slide: 2, problem: expect.stringContaining("Варіанти у відповіді інші") });
    expect(quizFixes([{ quiz: ask }])[0]!.problem).toContain("без слайда з відповіддю");
    expect(quizFixes([{ quiz: ask }], false, false)).toEqual([]);
    expect(quizFixes([{ quiz: ask, narration: "Варіант Г теж цікавий." }, { quiz: { ...ask, reveal: true } }])[0]!.problem).toContain("варіант Г");
    expect(quizFixes([{ quiz: { ...ask, correct: 7 } }])[0]!.problem).toContain("не позначено");
    expect(quizFixes([{ quiz: ask, board: [{ note: "", tex: "1+1=2" }] }])[0]!.problem).toContain("не вміщуються");
    expect(quizFixes([{ narration: "Літера «А» означає текст." }])).toEqual([]);
    expect(quizFixes([{ narration: "Правильна відповідь Б." }])[0]!.problem).toContain("на екрані такого варіанта немає");
  });
  it("accepts options of older lessons that are on the screen in any form", () => {
    expect(quizFixes([{ narration: "Варіант А чи Б?", example: { source: "Що зробите? А) Так Б) Ні" } }])).toEqual([]);
    expect(quizFixes([{ narration: "Відповідь Б.", diagram: { items: [{ title: "А", note: "x" }, { title: "Б", note: "y" }] } }])).toEqual([]);
    expect(namedLetters("варіанти А, Б і В")).toEqual(["А", "Б", "В"]);
    expect(namedLetters("Є варіант. А ще один варіант у школі")).toEqual([]);
  });
});
describe("promised visuals (D-267)", () => {
  const look = (narration: string, extra = {}) => promisedVisualFixes([{ visualType: "illustration", imagePrompt: "a frog", narration, ...extra }]);
  it("finds a map, a photo or a picture the voice points at and the slide does not have", () => {
    expect(look("Подивись на карту.")[0]!.problem).toContain("карти");
    expect(look("Подивись на це фото жаби.")[0]!.problem).toContain("фото");
    expect(look("Подивись на малюнок.", { visualType: "none", imagePrompt: "" })[0]!.problem).toContain("нічого");
    expect(look("Подивись на малюнок.")).toEqual([]);
    expect(look("Сонце — точка, наче країна на карті. Подивись на картки. Подивись на цих полководців: кожен тягне карту до себе.")).toEqual([]);
  });
  it("does not take a formula on the board for the scheme the voice points at", () => {
    const slide = { narration: "Чому ж у дужках? Подивись на схему.", board: [{ note: "Запис суми:", tex: "-2+(-3)" }], visualType: "none" };
    expect(promisedVisualFixes([slide])).toEqual([expect.objectContaining({ slide: 1, problem: expect.stringContaining("лише запис на дошці") })]);
    expect(promisedVisualFixes([{ ...slide, diagram: { items: [{}, {}] } }])).toEqual([]);
    expect(promisedVisualFixes([{ ...slide, narration: "Подивись на дошку." }])).toEqual([]);
  });
  it("knows when an AI picture is asked to write", () => {
    expect(asksForWriting("A poster with the words Hello")).toBe(true);
    expect(asksForWriting("An open book with blank pages, no text, no letters or numbers")).toBe(false);
  });
});
