import { describe, expect, it } from "vitest";
import { assertPublicText, publicTextProblem } from "./youtube-public-text";
import { FAMILY_STORY, FEEDBACK_EMAIL, withChannelFooter } from "./youtube-metadata";

describe("publicTextProblem", () => {
  it("blocks the parent's request to the AI (the myths playlist leak)", () => {
    expect(publicTextProblem("Я хочу створити серію коротких відео про Міфи Народів Світу\nзнайди ТОП-10 міфів з різних куточків світу та створи 10 сценаріїв, генерація має бути реалістичною, мова зрозуміла дітям 10-14 років, це буде перший пробний проект")).not.toBeNull();
    expect(publicTextProblem("створи 10 сценаріїв")).not.toBeNull();
    expect(publicTextProblem("Картинка: море на світанку")).not.toBeNull();
  });
  it("blocks the channel's forbidden labels and outside links", () => {
    expect(publicTextProblem("Урок 1. Безпека і мультимедіа", "title")).not.toBeNull();
    expect(publicTextProblem("Підготовка до Діагностичної роботи №4", "title")).not.toBeNull();
    expect(publicTextProblem("Уроки за програмою НУШ")).not.toBeNull();
    expect(publicTextProblem("Дивись https://example.com/x")).not.toBeNull();
    expect(publicTextProblem("Пишіть на someone@example.com")).not.toBeNull();
  });
  it("lets normal viewer text through", () => {
    expect(publicTextProblem("Грецькі боги та їхні пригоди | Міфи Народів Світу, серія 2", "title")).toBeNull();
    expect(publicTextProblem(withChannelFooter(`Дізнайся, як утворюється вітер, і знайди на карті мусони.\n\n${FAMILY_STORY}`))).toBeNull();
    expect(publicTextProblem(`Пишіть нам: ${FEEDBACK_EMAIL}. Дивіться також https://youtu.be/abc`)).toBeNull();
    expect(() => assertPublicText({ title: "Коло і довжина кола | Математика 6 клас", tags: ["математика", "6 клас"] })).not.toThrow();
  });
});

describe("AI-course vocabulary (D-243)", () => {
  it("lets the bare word prompt through only for adult AI-course texts", () => {
    const text = "Prompts from the video to copy and try:\n1) Write a short prompt for a birthday card.";
    expect(publicTextProblem(text)).toBe("промпт");
    expect(publicTextProblem(text, "description", [], true)).toBeNull();
    expect(publicTextProblem("Visual prompt: a sunny kitchen", "description", [], true)).toBe("промпт");
    expect(publicTextProblem("System prompt: you are a helper", "description", [], true)).toBe("промпт");
    expect(publicTextProblem("TODO prompt", "description", [], true)).toBe("технічне сміття");
    expect(() => assertPublicText({ description: text, aiCourse: true })).not.toThrow();
    expect(() => assertPublicText({ description: text })).toThrow();
  });
});
