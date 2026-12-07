import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAMILY_STORY, hasChapters, videoChapters, withChapters } from "./youtube-metadata";
import { mp3Seconds } from "./mp3-duration";
import { startHereVideos } from "./youtube-start-here";

describe("chapters in the video description (D-164)", () => {
  const slides = [
    { heading: "Стародавній Крит", seconds: 12.4 },
    { heading: "Палац у Кноссі", seconds: 31 },
    { heading: "", seconds: 20 },
    { heading: "Міф про Мінотавра", seconds: 6 },
    { heading: "Чому зникла цивілізація", seconds: 40.2 },
    { heading: "Підсумок", seconds: 8 },
  ];

  it("starts at 00:00 with «Вступ», merges short and headless slides, drops a short last part", () => {
    expect(videoChapters("Стародавній Крит", slides)).toBe([
      "Розділи уроку:", "00:00 Вступ", "00:12 Палац у Кноссі", "01:09 Чому зникла цивілізація",
    ].join("\n"));
  });

  it("names the title slide «Вступ» and drops lesson numbers from chapter names", () => {
    const text = videoChapters("Вітер", [{ heading: "Урок 1. Як утворюється вітер: від тиску до бризів", seconds: 12 }, { heading: "Урок 2. Бризи", seconds: 30 }, { heading: "Мусони", seconds: 30 }]);
    expect(text).toBe("Розділи уроку:\n00:00 Вступ\n00:12 Бризи\n00:42 Мусони");
  });

  it("gives nothing when fewer than three chapters remain", () => {
    expect(videoChapters("Тема", [{ heading: "Тема", seconds: 30 }, { heading: "Одне", seconds: 30 }])).toBe("");
    expect(videoChapters("Тема", [{ heading: "Тема", seconds: 5 }, { heading: "А", seconds: 4 }, { heading: "Б", seconds: 4 }])).toBe("");
  });

  it("drops paragraph numbers from headings and uses hours for long videos", () => {
    const text = videoChapters("X", [{ heading: "X", seconds: 3600 }, { heading: "§ 17. Рельєф", seconds: 60 }, { heading: "Річки", seconds: 60 }]);
    expect(text).toContain("0:00:00 Вступ");
    expect(text).toContain("1:00:00 Рельєф");
  });

  it("puts chapters before the family story, replaces old ones, keeps the limit", () => {
    const base = `Опис уроку.\n\n${FAMILY_STORY}\n\n#історія`;
    const chapters = "Розділи уроку:\n00:00 Вступ\n00:20 Палац\n01:00 Підсумок";
    const once = withChapters(base, chapters);
    expect(once).toBe(`Опис уроку.\n\n${chapters}\n\n${FAMILY_STORY}\n\n#історія`);
    expect(hasChapters(once)).toBe(true);
    expect(hasChapters(base)).toBe(false);
    const again = withChapters(once, chapters.replace("00:20", "00:25"));
    expect(again.match(/Розділи уроку:/g)).toHaveLength(1);
    expect(again).toContain("00:25 Палац");
    const long = withChapters(`${"Дуже довгий опис. ".repeat(400)}\n\n${FAMILY_STORY}`, chapters);
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(4800);
    expect(long).toContain(chapters);
    expect(long).toContain(FAMILY_STORY);
  });
});

describe("mp3 length (D-164)", () => {
  it("returns 0 for bytes that are not MP3", () => {
    expect(mp3Seconds(new Uint8Array([1, 2, 3, 4, 5, 6]))).toBe(0);
  });

  const ffmpeg = ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg"].find(p => existsSync(p));
  it.skipIf(!ffmpeg)("matches ffmpeg's length for real files (24 kHz mono and 44.1 kHz with an ID3 tag)", () => {
    const dir = mkdtempSync(join(tmpdir(), "mp3-"));
    for (const [rate, extra] of [["24000", []], ["44100", ["-metadata", "title=Тест", "-id3v2_version", "3"]]] as const) {
      const file = join(dir, `a${rate}.mp3`);
      execFileSync(ffmpeg!, ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=440:d=7.3", "-ar", rate, "-ac", "1", "-b:a", "64k", ...extra, file]);
      expect(mp3Seconds(new Uint8Array(readFileSync(file)))).toBeGreaterThan(7.25);
      expect(mp3Seconds(new Uint8Array(readFileSync(file)))).toBeLessThan(7.45);
    }
  });
});

describe("«Почни тут» (D-164)", () => {
  const c = (videoId: string, subject: string, score: number, at = "2026-12-01") => ({ videoId, subject, scores: { facts: score, age: score }, at });
  it("takes the best lesson of each subject first, then the next best", () => {
    expect(startHereVideos([c("a1", "a", 5), c("a2", "a", 4.9), c("b1", "b", 4), c("c1", "c", 3), c("d1", "d", 0)], 4)).toEqual(["a1", "b1", "c1", "a2"]);
  });
  it("prefers the newer lesson when scores are equal and skips duplicates", () => {
    expect(startHereVideos([c("old", "a", 5, "2026-11-01"), c("new", "b", 5, "2026-12-05"), c("new", "b", 5, "2026-12-05")])).toEqual(["new", "old"]);
  });
});
