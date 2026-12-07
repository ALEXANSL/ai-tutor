import { describe, expect, it } from "vitest";
import { playlistsByGrade, youtubeStudioLists, type StudioVideo } from "./youtube-studio";

const v = (patch: Partial<StudioVideo>): StudioVideo => ({ id: "d", subjectId: "s", title: "Т", state: "ready", video: "ready", videoAt: "a", ...patch });

describe("youtubeStudioLists (D-167)", () => {
  it("sorts lessons into attention, queue and channel", () => {
    const lists = youtubeStudioLists([
      v({ id: "held", youtube: "held" }),
      v({ id: "queued", published: "true" }),
      v({ id: "pending", youtube: "pending" }),
      v({ id: "live", youtube: "ready", youtubeVideo: "x", youtubeVideoAt: "a" }),
      v({ id: "stale", youtube: "ready", youtubeVideo: "y", youtubeVideoAt: "old" }),
      v({ id: "draft" }),
      v({ id: "author", digestTitle: "Нове", youtube: "ready", youtubeVideo: "z" }),
    ]);
    expect(lists.attention.map(x => x.id)).toEqual(["held", "stale"]);
    expect(lists.queue.map(x => x.id)).toEqual(["queued", "pending"]);
    expect(lists.onChannel.map(x => x.id)).toEqual(["live", "stale"]);
    expect(lists.author.map(x => x.id)).toEqual(["author"]);
  });
});

describe("playlistsByGrade (D-167)", () => {
  it("groups the keeper's playlists by grade, newest grade first", () => {
    const names: Record<string, string> = { a: "ІСТОРІЯ", b: "Географія" };
    const groups = playlistsByGrade({ "6:a": "P1", "7:b": "P2", "6:b": "P3", "6:gone": "P4" }, id => names[id]);
    expect(groups.map(g => g.grade)).toEqual([7, 6]);
    expect(groups[1]!.items.map(p => p.title)).toEqual(["Географія · 6 клас", "Історія · 6 клас"]);
  });
});
