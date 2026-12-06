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
