import { describe, expect, it } from "vitest";
import { seriesCoverScene, seriesPlaylistDescription, clockOf, episodeLengthProblem, episodeSource, isYouTubeLink, looksLikeVideo, mp4Seconds, episodeNumber, matchSeriesVideos, seriesVideoDescription, seriesVideoTitle, youtubeId, type SeriesRef } from "./youtube-series";

const series: SeriesRef = {
  id: "s1", title: "Міфи народів світу", kind: "cartoon", audience: "kids",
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
  it("checks the file is a video", () => {
    const mp4 = new Uint8Array(60_000); mp4.set([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70]);
    expect(looksLikeVideo(mp4)).toBe(true);
    expect(looksLikeVideo(new TextEncoder().encode("<html>".repeat(20_000)))).toBe(false);
  });
  it("measures an mp4 and refuses previews or stray clips", () => {
    const box = (name: string, body: Uint8Array) => { const b = new Uint8Array(8 + body.length); new DataView(b.buffer).setUint32(0, b.length); b.set([...name].map(c => c.charCodeAt(0)), 4); b.set(body, 8); return b; };
    const mvhd = new Uint8Array(100); const v = new DataView(mvhd.buffer); v.setUint32(12, 1000); v.setUint32(16, 121_000);
    const file = new Uint8Array([...box("ftyp", new Uint8Array(16)), ...box("free", new Uint8Array(40)), ...box("moov", box("mvhd", mvhd))]);
    expect(mp4Seconds(file)).toBe(121);
    expect(clockOf(121)).toBe("2:01");
    expect(mp4Seconds(new Uint8Array(64))).toBeNull();
    expect(episodeLengthProblem(121, { minutes: 3, minutesMax: 5 })).toBeNull();
    expect(episodeLengthProblem(15, { minutes: 3 })).toMatch(/прев’ю/);
    expect(episodeLengthProblem(3600, { minutes: 3, minutesMax: 5 })).toMatch(/довше/);
    expect(episodeLengthProblem(null, { minutes: 3 })).toMatch(/Download/);
  });
  it("puts an uploaded file first, then a pasted link, nothing once on YouTube", () => {
    expect(episodeSource({ videoUrl: "https://video.pictory.ai/a/b", file: { path: "scenario-episodes/f/s/1-x.mp4" } })).toBe("file:scenario-episodes/f/s/1-x.mp4");
    expect(episodeSource({ videoUrl: "https://cdn.pictory.ai/ep.mp4" })).toBe("https://cdn.pictory.ai/ep.mp4");
    expect(episodeSource({ videoUrl: "https://youtu.be/RIKQ2R8fBYc", file: { path: "x" } })).toBeNull();
    expect(episodeSource({})).toBeNull();
  });
  it("never puts the parent's request into the playlist description", () => {
    const text = seriesPlaylistDescription({ ...series, idea: "Я хочу створити серію… це буде перший пробний проект" } as SeriesRef);
    expect(text).not.toMatch(/пробний проект|Я хочу/);
    expect(text).toMatch(/1\. /);
    expect(text).toContain("не є офіційним");
  });
});

describe("seriesCoverScene", () => {
  const base = { id: "s", title: "Свята", audience: "kids" as const, episodes: [{ title: "Різдво", logline: "Звичаї" }] };
  it("asks for a cartoon picture only for a cartoon", () => {
    expect(seriesCoverScene({ ...base, kind: "cartoon" }, 0)).toContain("мультяшна");
    expect(seriesCoverScene({ ...base, kind: "explainer" }, 0)).not.toContain("мультяшна");
  });
});
