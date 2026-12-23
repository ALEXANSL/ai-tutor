import { expect, it } from "vitest";
import { exerciseNumbers, exerciseSource, onlyExerciseNumbers } from "./homework-condition";

it("reads the numbers of the exercises, not pages or dates", () => {
  expect(exerciseNumbers("§12, вправи 245 (1, 2), 247; с. 75")).toEqual(["245", "247"]);
  expect(exerciseNumbers("№ 5–7, завд. 12.4")).toEqual(["5", "6", "7", "12.4"]);
  expect(exerciseNumbers("Прочитати с. 93–99, вивчити § 14")).toEqual([]);
});
it("recognises a bare number (Q19) and lets every real condition through", () => {
  for (const bare of ["Вправа 245", "§12, № 5-7", "Виконати завдання 4 на с. 75 письмово", "Допоможи мені, будь ласка: задача 18", "впр. 3", "завд. 300"]) expect(onlyExerciseNumbers(bare), bare).toBe(true);
  for (const real of ["Вивчити § 12", "Завдання 4: порівняй двох героїв", "№ 5. 2x + 3 = 7", "Задача 18. Потяг проїхав 120 км за 2 години", "Підготуй презентацію", "№ 5: завдяки чому", ""]) expect(onlyExerciseNumbers(real), real).toBe(false);
});
it("accepts a number only with a confirmed source", () => {
  const source = { exercises: ["245", "№ 246 (усно)"], pages: [74, 75] };
  expect(exerciseSource("Вправи 245, 246", source)).toEqual({ status: "clear" });
  expect(exerciseSource("Вправи 245, 250", source)).toEqual({ status: "missing" });
  expect(exerciseSource("с. 75, завдання 4", source)).toEqual({ status: "pages", pages: [75] });
  expect(exerciseSource("с. 90, завдання 4", source)).toEqual({ status: "missing" });
});
