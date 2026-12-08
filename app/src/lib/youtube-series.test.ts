import { describe, expect, it } from "vitest";
import { matchSeriesVideos, seriesVideoDescription, seriesVideoTitle, youtubeId, type SeriesRef } from "./youtube-series";

const series: SeriesRef = {
  id: "s1", title: "Міфи народів світу", idea: "Короткі мультики про міфи.", kind: "cartoon", audience: "kids",
  episodes: [
    { title: "Прометей дарує вогонь", logline: "Титан приносить людям вогонь." },
    { title: "Тор і його молот", logline: "Скандинавський бог шукає молот.", videoUrl: "https://youtu.be/AAAAAAAAAAA" },
  ],
};

describe("series videos (D-171)", () => {
  it("reads video ids from links", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=RIKQ2R8fBYc&t=3")).toBe("RIKQ2R8fBYc");
    expect(youtubeId("https://youtu.be/RIKQ2R8fBYc")).toBe("RIKQ2R8fBYc");
    expect(youtubeId("https://pictory.ai/v/123")).toBeNull();
  });
  it("matches episodes by the pasted link and by title", () => {
    const found = matchSeriesVideos([series], [
      { id: "AAAAAAAAAAA", snippet: { title: "що завгодно" } },
      { id: "BBBBBBBBBBB", snippet: { title: "Міф: Прометей дарує вогонь людям" } },
      { id: "CCCCCCCCCCC", snippet: { title: "Як утворюється вітер" } },
    ]);
    expect(found.get("AAAAAAAAAAA")).toEqual({ seriesId: "s1", index: 1 });
    expect(found.get("BBBBBBBBBBB")).toEqual({ seriesId: "s1", index: 0 });
    expect(found.has("CCCCCCCCCCC")).toBe(false);
  });
  it("names the series and the episode number", () => {
    expect(seriesVideoTitle(series, 0)).toBe("Прометей дарує вогонь | Міфи народів світу, серія 1");
    const text = seriesVideoDescription(series, 1);
    expect(text).toContain("серія 2 з 2");
    expect(text).toContain("Підписуйтеся на канал");
  });
});
