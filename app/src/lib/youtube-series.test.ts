import { describe, expect, it } from "vitest";
import { isYouTubeLink, looksLikeVideo, mp4InPage, episodeNumber, matchSeriesVideos, seriesVideoDescription, seriesVideoTitle, youtubeId, type SeriesRef } from "./youtube-series";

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
  it("matches hand-uploaded cartoons by a similar title or «серія N», never lessons", () => {
    const three: SeriesRef = { ...series, episodes: [...series.episodes, { title: "Мауї ловить сонце", logline: "Полінезійський герой." }] };
    const found = matchSeriesVideos([three], [
      { id: "DDDDDDDDDDD", snippet: { title: "Прометей дарував вогонь людям" } },
      { id: "EEEEEEEEEEE", snippet: { title: "Міфи народів світу. Серія 3" } },
      { id: "FFFFFFFFFFF", snippet: { title: "Як утворюється вітер" } },
      { id: "GGGGGGGGGGG", snippet: { title: "Крит, Кносс і Мікени: що кажуть міфи, серія 2" } },
    ], new Set(["GGGGGGGGGGG"]));
    expect(found.get("DDDDDDDDDDD")).toEqual({ seriesId: "s1", index: 0 });
    expect(found.get("EEEEEEEEEEE")).toEqual({ seriesId: "s1", index: 2 });
    expect(found.has("FFFFFFFFFFF")).toBe(false);
    expect(found.has("GGGGGGGGGGG")).toBe(false);
  });
  it("reads the episode number", () => {
    expect(episodeNumber("Міфи народів світу — серія 10")).toBe(10);
    expect(episodeNumber("3. Мауї ловить сонце")).toBe(3);
    expect(episodeNumber("Episode 4: Thor")).toBe(4);
    expect(episodeNumber("Коло і довжина кола")).toBeNull();
  });
  it("names the series and the episode number", () => {
    expect(seriesVideoTitle(series, 0)).toBe("Прометей дарує вогонь | Міфи народів світу, серія 1");
    const text = seriesVideoDescription(series, 1);
    expect(text).toContain("серія 2 з 2");
    expect(text).toContain("Підписуйтеся на канал");
  });
  it("tells YouTube links from Pictory files", () => {
    expect(isYouTubeLink("https://youtu.be/RIKQ2R8fBYc")).toBe(true);
    expect(isYouTubeLink("https://www.youtube.com/watch?v=RIKQ2R8fBYc")).toBe(true);
    expect(isYouTubeLink("https://pictory-prod.s3.amazonaws.com/a/b/video.mp4?X-Amz-Signature=abc&v=RIKQ2R8fBYc")).toBe(false);
  });
  it("finds the mp4 in a share page and checks the file", () => {
    expect(mp4InPage('<meta property="og:video" content="https://cdn.pictory.ai/x/ep1.mp4?sig=1&amp;e=2">', "https://video.pictory.ai/v/1")).toBe("https://cdn.pictory.ai/x/ep1.mp4?sig=1&e=2");
    expect(mp4InPage('<a href="/download/ep1.mp4">', "https://video.pictory.ai/v/1")).toBe("https://video.pictory.ai/download/ep1.mp4");
    expect(mp4InPage("<html>no video</html>", "https://x.ai")).toBeNull();
    const mp4 = new Uint8Array(60_000); mp4.set([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70]);
    expect(looksLikeVideo(mp4)).toBe(true);
    expect(looksLikeVideo(new TextEncoder().encode("<html>".repeat(20_000)))).toBe(false);
  });
});
