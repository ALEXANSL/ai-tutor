import { beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ article: vi.fn(), search: vi.fn(), download: vi.fn(), object: vi.fn() }));
vi.mock("@/server/studio/illustrations", () => ({ articlePicture: f.article, commonsPictures: f.search, objectPictures: f.object, downloadCommonsPicture: f.download, normaliseIllustration: async (b: Buffer) => b }));
vi.mock("server-only", () => ({}));
import { relevantCommonsFile, slidePicture } from "./design";
beforeEach(() => { vi.resetAllMocks(); f.download.mockResolvedValue(Buffer.from("x")); f.object.mockResolvedValue([]); });

describe("relevantCommonsFile (D-172)", () => {
  it("keeps a file named after the searched object", () => {
    expect(relevantCommonsFile("Great Pyramid of Giza", "Kheops-Pyramid.jpg")).toBe(true);
    expect(relevantCommonsFile("Bust of Pericles", "Pericles Pio-Clementino Inv269.jpg")).toBe(true);
  });
  it("rejects unrelated files and scanned pages", () => {
    expect(relevantCommonsFile("teenager sleeping", "Glass figurine on table.jpg")).toBe(false);
    expect(relevantCommonsFile("healthy food teenager", "Annual report 2019 page 1.jpg")).toBe(false);
    expect(relevantCommonsFile("teenager growth", "Teenager growth chart.pdf")).toBe(false);
  });
});

describe("slidePicture (D-265)", () => {
  const file = (pageId: number, title: string) => ({ pageId, title, url: `u${pageId}`, sourceUrl: `https://commons.wikimedia.org/wiki/${pageId}`, credit: "Автор", license: "CC BY-SA 4.0" });
  it("looks at the article's own picture and the found files, and takes the one that fits", async () => {
    f.article.mockResolvedValue(file(1, "Ishtar Gate Pergamon.jpg"));
    f.object.mockResolvedValue([file(2, "Ishtar Gate model.jpg"), file(3, "Glass on table.jpg"), file(4, "Ishtar Gate Berlin.jpg"), file(1, "Ishtar Gate Pergamon.jpg")]);
    const choose = vi.fn().mockResolvedValue(2);
    expect(await slidePicture("Ishtar Gate", choose)).toMatchObject({ credit: expect.stringContaining("Ishtar Gate Berlin") });
    expect(choose.mock.calls[0]![0].map((p: { title: string }) => p.title)).toEqual(["Ishtar Gate Pergamon.jpg", "Ishtar Gate model.jpg", "Ishtar Gate Berlin.jpg"]);
    expect(f.search).not.toHaveBeenCalled();
  });
  it("looks at the next files when none of the first four fits", async () => {
    f.article.mockResolvedValue(undefined);
    f.search.mockResolvedValue([1, 2, 3, 4, 5, 6].map(n => ({ ...file(n, `Ishtar Gate ${n}.jpg`), license: "CC BY-SA 3.0 de" })));
    const choose = vi.fn().mockResolvedValueOnce(-1).mockResolvedValueOnce(1);
    expect(await slidePicture("Ishtar Gate", choose)).toMatchObject({ credit: expect.stringContaining("Ishtar Gate 6") });
  });
  it("still opens the article's photo when the list of files took long", async () => {
    vi.useFakeTimers();
    try {
      f.article.mockResolvedValue(file(1, "Ishtar Gate Pergamon.jpg"));
      f.object.mockImplementation(async () => { vi.advanceTimersByTime(61_000); return []; });
      expect(await slidePicture("Ishtar Gate", vi.fn().mockResolvedValue(0))).toMatchObject({ credit: expect.stringContaining("Pergamon") });
    } finally { vi.useRealTimers(); }
  });
  it("stops opening files when the time of the search is over", async () => {
    vi.useFakeTimers();
    try {
      f.article.mockResolvedValue(undefined);
      f.search.mockResolvedValue(Array.from({ length: 20 }, (_, n) => file(n + 1, `Ishtar Gate ${n}.jpg`)));
      f.download.mockImplementation(async () => { vi.advanceTimersByTime(15_000); throw new Error("timeout"); });
      expect(await slidePicture("Ishtar Gate", vi.fn())).toBeUndefined();
      expect(f.download).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
  });
  it("gives no photo when none shows the object, and passes over a file that does not open", async () => {
    f.article.mockRejectedValue(new Error("down"));
    f.search.mockResolvedValue([file(2, "Ishtar Gate model.jpg"), file(4, "Ishtar Gate Berlin.jpg")]);
    f.download.mockRejectedValueOnce(new Error("400"));
    const choose = vi.fn().mockResolvedValue(-1);
    expect(await slidePicture("Ishtar Gate", choose)).toBeUndefined();
    expect(choose.mock.calls[0]![0]).toHaveLength(1);
  });
});
