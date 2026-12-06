import { describe, expect, it } from "vitest";
import { completeScript, digestDescription, digestPlan, digestTitle, type DigestLesson } from "./youtube-digest";

const lessons: DigestLesson[] = [
  { id: "a", title: "§ 21. Крит, Кносс і Мікени", subject: "Історія", videoId: "sVW_O_8j19E", visual: { kind: "photo", path: "f/p/a.jpg" } },
  { id: "b", title: "Урок 7. Сонячна система", subject: "Пізнаємо природу", videoId: "eNKmsW5nKfw" },
];

describe("«Від автора» video (D-162)", () => {
  it("briefs every lesson and always invites wishes under the video", () => {
    const s = completeScript(lessons, { title: "", intro: "", briefs: ["Палац у Кноссі."], outro: "Дякуємо!" });
    expect(s.briefs).toEqual(["Палац у Кноссі.", "Новий урок: Сонячна система."]);
    expect(s.outro).toMatch(/побажання ви можете залишити під цим відео/);
    expect(s.title).toBe("Нові уроки на каналі");
  });

  it("makes a cover, one slide per lesson with its own picture and a closing slide, no new images", () => {
    const plan = digestPlan(lessons, completeScript(lessons, { title: "Нові уроки", intro: "Привіт! Це ШІ-Репетитор.", briefs: ["А", "Б"], outro: "Свої побажання залишайте під цим відео." }));
    expect(plan.slides).toHaveLength(4);
    expect(plan.slides[0]!.cover).toBe(true);
    expect(plan.slides[1]!.heading).toBe("Крит, Кносс і Мікени");
    expect(plan.slides[1]!.visual?.path).toBe("f/p/a.jpg");
    expect(plan.slides[2]!.heading).toBe("Сонячна система");
    expect(plan.slides.every(s => s.visual && s.looked)).toBe(true);
  });

  it("describes the lessons with links, the family story and no school numbering", () => {
    const script = { title: "Нові уроки: Крит і Сонячна система", intro: "Привіт!", briefs: [], outro: "" };
    const text = digestDescription(lessons, script);
    expect(text).toContain("https://youtu.be/sVW_O_8j19E");
    expect(text).toContain("не є офіційним джерелом");
    expect(text).toMatch(/коментарях під цим відео/);
    expect(text).not.toMatch(/§|Урок 7|НУШ/);
    expect(digestTitle({ ...script, title: "Крит і Сонце" })).toBe("Нові уроки: Крит і Сонце");
  });
});
