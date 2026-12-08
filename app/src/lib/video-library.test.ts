import { describe, expect, it } from "vitest";
import { isSafeLink, youtubeEmbed } from "./video-library";

describe("video library links", () => {
  it("plays YouTube links inside the app", () => {
    expect(youtubeEmbed("https://www.youtube.com/watch?v=abcDEF12345")).toBe("https://www.youtube-nocookie.com/embed/abcDEF12345?rel=0");
    expect(youtubeEmbed("https://youtu.be/abcDEF12345?t=3")).toBe("https://www.youtube-nocookie.com/embed/abcDEF12345?rel=0");
    expect(youtubeEmbed("https://youtube.com/shorts/abcDEF12345")).toBe("https://www.youtube-nocookie.com/embed/abcDEF12345?rel=0");
  });
  it("opens other links outside and rejects unsafe ones", () => {
    expect(youtubeEmbed("https://app.pictory.ai/v/123")).toBeNull();
    expect(youtubeEmbed("not a url")).toBeNull();
    expect(isSafeLink("https://app.pictory.ai/v/123")).toBe(true);
    expect(isSafeLink("javascript:alert(1)")).toBe(false);
  });
});
