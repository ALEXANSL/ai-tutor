import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { subjectStyle } from "./subject-style";

it("maps the family's subject names to a style section", () => {
  expect(subjectStyle("Історія України")).toBe("history");
  expect(subjectStyle("Всесвітня історія. Історія України (інтегрований курс)")).toBe("history");
  expect(subjectStyle("Географія")).toBe("geography");
  expect(subjectStyle("Українська література")).toBe("ukrainian_literature");
  expect(subjectStyle("Зарубіжна література")).toBe("world_literature");
  expect(subjectStyle("Українська мова")).toBe("ukrainian_language");
  expect(subjectStyle("Англійська мова")).toBe("english");
  expect(subjectStyle("Інформатика")).toBe("informatics");
  expect(subjectStyle("Пізнаємо природу")).toBe("science");
  expect(subjectStyle("Математика")).toBeNull();
  expect(subjectStyle("")).toBeNull();
});

it("has a section in prompts/subject_styles.md for every style and for the team", () => {
  const text = readFileSync(join(process.cwd(), "prompts", "subject_styles.md"), "utf8");
  for (const key of ["team", "history", "geography", "ukrainian_literature", "world_literature", "ukrainian_language", "english", "informatics", "science", "arts", "health"]) {
    expect(text).toContain(`\n## ${key}\n`);
  }
});
