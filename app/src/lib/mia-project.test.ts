import { expect, it } from "vitest";
import { courseSummary, projectBrief, projectTopic } from "./mia-project";
import { destinations } from "./jarvis-controls";

it("distinguishes the roadmap, release evidence and commands", () => {
  expect(projectTopic("Що вже зроблено в додатку?")).toBe("features");
  for (const item of destinations) expect(projectBrief("features")).toContain(item.label);
  expect(projectTopic("Які плани на наступний дорослий курс?")).toBe("plan");
  expect(projectBrief("plan")).toContain("12 модулів");
  expect(projectTopic("Який курс уже опубліковано на YouTube?")).toBe("published");
  expect(projectTopic("Створи курс для дорослих")).toBeUndefined();
  expect(projectTopic("Курс долара на завтра")).toBeUndefined();
});

it("does not equate readiness or uploads with public visibility", () => {
  const base = { title: "Демо", archived: false, language: "uk", audience: "adult", status: { key: "ready", label: "Готово" },
    moduleCounts: { total: 3, ready: 3, working: 0, failed: 0, stopped: 0, notStarted: 0, youtubeUploads: 0 } } as const;
  expect(courseSummary([base], true)).toContain("не підтверджено");
  const uploaded = { ...base, moduleCounts: { ...base.moduleCounts, youtubeUploads: 2 } };
  const reply = courseSummary([uploaded, { ...uploaded, title: "Приватне", audience: "child" }], true);
  expect(reply).toContain("2 з 3");
  expect(reply).toContain("не перевірено");
  expect(reply).not.toContain("Приватне");
});
