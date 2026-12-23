import { expect, it, vi } from "vitest";
import { mathProblemsSource } from "./source";

const db = vi.hoisted(() => ({ solutions: vi.fn(), exercises: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({
  forFamily: () => ({ select: () => ({ eq: () => ({ in: () => ({ returns: db.exercises }) }) }) }),
}));
vi.mock("@/server/supabase/clients", () => ({
  createServiceClient: () => ({ from: () => ({ select: () => ({ in: () => ({ returns: db.solutions }) }) }) }),
}));
vi.mock("@/server/lessons/mathCourseV2View", () => ({
  getMathCourseV2LessonView: async () => ({ packageId: "p", title: "Ділення", screens: [], objectives: [] }),
}));
const exercise = { id: "e", original_number: "42", lesson_id: "l", display_md: "40 : 4" };
const part = { label: "а", steps_md: ["40 : 4 = 10"], answer_md: "10" };
function read(numbers = ["42"]) {
  db.exercises.mockResolvedValue({ data: [exercise] });
  return mathProblemsSource("family", "l", numbers);
}
it("keeps the verified steps and result in the teaching material", async () => {
  db.solutions.mockResolvedValue({ data: [{ exercise_id: "e", parts: [part] }] });
  const result = await read();
  expect(result.text).toContain("40 : 4 = 10");
  expect(result.text).toContain("Відповідь: 10");
});
it("does not drop a missing problem or silently shorten an oversized set", async () => {
  await expect(read(["42", "43"])).rejects.toThrow("№ 43");
  await expect(read(Array(9).fill("42"))).rejects.toThrow("до 8");
});
it("distinguishes a failed lookup from missing steps or an empty last answer", async () => {
  db.solutions.mockResolvedValue({ error: new Error() });
  await expect(read()).rejects.toThrow("прочитати");
  for (const parts of [[], [{ ...part, steps_md: [" "] }], [part, { ...part, answer_md: "" }]]) {
    db.solutions.mockResolvedValue({ data: [{ exercise_id: "e", parts }] });
    await expect(read()).rejects.toThrow("№ 42");
  }
});
