import { describe, expect, it } from "vitest";
import { missingPictures } from "./youtube-quality";

describe("missingPictures (D-172)", () => {
  const pic = { visualType: "illustration", visual: { kind: "ai", path: "p.jpg" } };
  const bare = { visualType: "illustration", visual: { kind: "none" } };
  it("holds a lesson when many planned pictures are missing", () => {
    const slides = [{ cover: true as const, visualType: "none" }, ...Array(30).fill(pic), ...Array(20).fill(bare)];
    expect(missingPictures(slides)).toEqual({ planned: 50, missing: 20, hold: true });
  });
  it("lets a lesson through with a couple of gaps and ignores slides without a planned picture", () => {
    const slides = [...Array(18).fill(pic), ...Array(2).fill(bare), ...Array(5).fill({ visualType: "none", visual: { kind: "none" } })];
    expect(missingPictures(slides).hold).toBe(false);
  });
});
