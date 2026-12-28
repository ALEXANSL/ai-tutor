import { readFileSync } from "node:fs";
import { join } from "node:path";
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

it("keeps the spoken curriculum in sync with the published plan", () => {
  const plan = readFileSync(join(__dirname, "../../../docs/chatgpt-middle/README.md"), "utf8");
  const answer = projectBrief("plan")!;
  for (const fact of ["ChatGPT Middle", "Від діалогу до перевіреного рішення", "12 модулів", "8–12 хвилин", "18 модулів"]) {
    expect(plan).toContain(fact);
    expect(answer).toContain(fact);
  }
});

it("leaves other intents to their existing handlers", () => {
  for (const words of [
    "Підготуй сценарій курсу для дорослих про ChatGPT", "Напиши курс для дорослих про безпеку",
    "Хочу курс про ChatGPT для дорослих на 8 уроків", "Статистика каналу дорослих курсів",
    "Скільки переглядів на каналі дорослих курсів", "Які завантаження на каналі дорослих курсів",
    "Що я казав про дорослий курс?", "Чи запланована нова модель ChatGPT",
  ]) expect(projectTopic(words), words).toBeUndefined();
});
