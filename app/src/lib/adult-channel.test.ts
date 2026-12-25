import { describe, expect, it } from "vitest";
import { ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_ABOUT_EN, ADULT_CHANNEL_KEYWORDS, coursePlaylistAbout, moduleVideoTitle } from "./adult-channel";
import { ADULT_FOOTER } from "./course-youtube";
import { publicTextProblem } from "./youtube-public-text";

const COURSE = "ChatGPT для повсякденного життя: від першого запиту до впевненої роботи";

describe("adult channel public texts (D-232)", () => {
  it("pass the public text gate and keep the honest story", () => {
    for (const text of [ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_ABOUT_EN, ADULT_FOOTER, coursePlaylistAbout(COURSE, ["Знайомство: що ChatGPT вміє, а чого ні", "Безпека і приватність"])]) {
      expect(publicTextProblem(text)).toBeNull();
      expect(text).not.toMatch(/НУШ|за програмою/u);
    }
    expect(ADULT_CHANNEL_ABOUT).toMatch(/понад 30-річним досвідом/u);
    expect(ADULT_CHANNEL_ABOUT).not.toMatch(/тато|доньк/u);
    expect(ADULT_CHANNEL_ABOUT).toMatch(/Підписуйтеся/u);
    expect(ADULT_CHANNEL_ABOUT).toContain("https://www.youtube.com/@AI-TUTOR-UA");
    expect(ADULT_FOOTER).toContain("https://www.youtube.com/@AI-TUTOR-UA");
    expect(ADULT_CHANNEL_ABOUT.length).toBeLessThan(1000);
    expect(ADULT_CHANNEL_ABOUT_EN.length).toBeLessThan(1000);
    expect(ADULT_CHANNEL_ABOUT_EN).toMatch(/over 30 years/);
    expect(ADULT_CHANNEL_ABOUT_EN).not.toMatch(/dad|daughter/);
  });

  it("keywords are short phrases that fit YouTube's limit", () => {
    expect(ADULT_CHANNEL_KEYWORDS.join(", ").length).toBeLessThan(500);
    for (const k of ADULT_CHANNEL_KEYWORDS) expect(publicTextProblem(k, "tag")).toBeNull();
  });

  it("numbers playlist modules and never uses the plan's notes", () => {
    const about = coursePlaylistAbout(COURSE, ["Знайомство: що ChatGPT вміє, а чого ні", "Як розмовляти з ШІ"]);
    expect(about).toContain("Модуль 1. Знайомство: що ChatGPT вміє, а чого ні\nМодуль 2. Як розмовляти з ШІ");
  });

  it("module title keeps «Модуль N.» and adds the course's short name when it fits", () => {
    expect(moduleVideoTitle("Модуль 1. Знайомство: що ChatGPT вміє, а чого ні", COURSE)).toBe("Модуль 1. Знайомство: що ChatGPT вміє, а чого ні | ChatGPT для повсякденного життя");
    const long = "Модуль 18. Керуємо стилем і пам'яттю ШІ: без води, без «розумничання», без панібратства";
    expect(moduleVideoTitle(long, COURSE)).toBe(long);
  });
});

describe("English course playlist (D-235)", () => {
  it("is all English and numbers modules «Module N.»", () => {
    const about = coursePlaylistAbout("ChatGPT for Everyday Life", ["Module 1. Meet ChatGPT", "Talk to AI"], true);
    expect(about).toContain("Module 1. Meet ChatGPT\nModule 2. Talk to AI");
    expect(about).not.toMatch(/[А-Яа-яІіЇїЄє]/u);
    expect(publicTextProblem(about)).toBeNull();
  });
});
