import { describe, expect, it } from "vitest";
import { lessonThumbnail, thumbColor, THUMB_H, THUMB_W } from "./thumbnail";

describe("lesson cover (D-163)", () => {
  it("uses the subject's brand colour", () => {
    expect(thumbColor("Історія")).toBe("#C0662E");
    expect(thumbColor("Математика")).toBe("#3BA9FF");
    expect(thumbColor(null)).toBe("#FF7A50");
  });

  it("draws a 1280×720 JPEG under YouTube's 2 MB limit, with or without a picture", async () => {
    const jpeg = await lessonThumbnail({ title: "§ 21. Крит, Кносс і Мікени: міфи та археологічні знахідки", subject: "Історія", grade: 6 });
    expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(jpeg.length).toBeLessThan(2 * 1024 * 1024);
    const sharp = (await import("sharp")).default;
    const meta = await sharp(jpeg).metadata();
    expect([meta.width, meta.height]).toEqual([THUMB_W, THUMB_H]);
  }, 20_000);
});

describe("cover text (Alex 2026-12-08)", () => {
  it("keeps a few big words: the topic before the colon, cut at a comma", async () => {
    const { coverText } = await import("./thumbnail");
    expect(coverText("Крит, Кносс і Мікени: що кажуть міфи й археологія | Історія 6 клас")).toBe("Крит, Кносс і Мікени");
    expect(coverText("Коло, круг, площа круга, сектор і кільце: задачі")).toBe("Коло, круг, площа круга");
    expect(coverText("Як утворюється вітер: тиск, бризи")).toBe("Як утворюється вітер");
    expect(coverText("Як святкують Різдво в різних країнах")).toBe("Як святкують Різдво в різних країнах");
    expect(coverText("Куди зникло 31 грудня? Новорічна подорож навколо світу")).toBe("Куди зникло 31 грудня?");
  });

  it("names the work, never the author in brackets (D-208)", async () => {
    const { coverText } = await import("./thumbnail");
    expect(coverText("Різдвяна історія ослика Хвостика (Олександр Гаврош): мрія і диво | Українська література 6 клас")).toBe("Різдвяна історія ослика Хвостика");
    expect(coverText("Вертеп Маленького Хлопчика (Ігор Калинець): тема, ідея, добро")).toBe("Вертеп Маленького Хлопчика");
    expect(coverText("Єва і білосніжна квітка лілії: тема, ідея, символ лілії")).toBe("Єва і білосніжна квітка лілії");
  });
});
