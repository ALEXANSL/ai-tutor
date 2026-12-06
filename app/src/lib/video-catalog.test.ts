import { expect, it } from "vitest";
import { filterVideoTopics, type VideoTopicRow } from "./video-catalog";

const row = (over: Partial<VideoTopicRow>): VideoTopicRow => ({ subjectId: "s", subject: "Інформатика", topicId: Math.random().toString(), title: "t", priority: false, videos: 0, prompt: false, deck: null, ...over });

it("lists lessons without a real video, nature/geography/history first", () => {
  const rows = [row({ subject: "Інформатика" }), row({ subject: "Географія", priority: true }), row({ subject: "Історія", videos: 1, priority: true })];
  const need = filterVideoTopics(rows, "need");
  expect(need.map(r => r.subject)).toEqual(["Географія", "Інформатика"]);
  expect(filterVideoTopics(rows, "video").map(r => r.subject)).toEqual(["Історія"]);
});

it("separates lessons that have a Pictory prompt but no video yet", () => {
  const rows = [row({ prompt: true }), row({ prompt: true, videos: 2 }), row({})];
  expect(filterVideoTopics(rows, "prompt")).toHaveLength(1);
  expect(filterVideoTopics(rows, "all")).toHaveLength(3);
});
