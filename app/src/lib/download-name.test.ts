import { describe, expect, it } from "vitest";
import { downloadName, transliterate } from "./download-name";

describe("downloadName (D-197)", () => {
  it("gives the lesson a readable Latin file name", () => {
    expect(downloadName("Моя перша вебсторінка HTML — інформатика, 6 клас", "pptx")).toBe("Moia persha vebstorinka HTML - informatyka 6 klas.pptx");
    expect(downloadName("Як людина освоює космос", "mp4")).toBe("Yak liudyna osvoiuie kosmos.mp4");
    expect(downloadName("Щедрик: «Їжак» і Юля", "mp4")).toBe("Shchedryk Yizhak i Yulia.mp4");
  });
  it("is plain ASCII and never empty", () => {
    expect(downloadName("???", "mp4")).toBe("urok.mp4");
    expect(/^[\x20-\x7e]+$/.test(downloadName("Ґанок і з’їзд 😀 / тест", "pptx"))).toBe(true);
  });
  it("follows the official table", () => {
    expect(transliterate("Згорани Розгон Знам’янка Феодосія")).toBe("Zghorany Rozghon Znamianka Feodosiia");
  });
});
