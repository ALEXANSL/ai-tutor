/** Subjects where a real video (Pictory) helps most: nature, geography, history (Alex 2026-12-06). */
export const VIDEO_PRIORITY = /природ|географ|істор|біолог|пізнаємо/iu;

export interface VideoTopicRow {
  subjectId: string; subject: string; topicId: string; title: string;
  /** Nature, geography, history: real video first. */
  priority: boolean;
  /** Real videos uploaded to this lesson (Pictory or any other), not the MP4 of a presentation. */
  videos: number;
  /** A Pictory prompt (script) is saved for this lesson. */
  prompt: boolean;
  /** State of the lesson's narrated presentation, if any. */
  deck: string | null;
}

export type VideoTopicFilter = "need" | "prompt" | "video" | "all";
export const VIDEO_TOPIC_FILTERS: Record<VideoTopicFilter, string> = { need: "Потрібне відео", prompt: "Є промпт, немає відео", video: "Є справжнє відео", all: "Усі уроки" };

export function filterVideoTopics(rows: readonly VideoTopicRow[], filter: VideoTopicFilter) {
  const pick = rows.filter(row => filter === "all" || (filter === "video" ? row.videos > 0 : filter === "prompt" ? row.prompt && !row.videos : !row.videos));
  return [...pick].sort((a, b) => Number(b.priority) - Number(a.priority) || a.subject.localeCompare(b.subject, "uk"));
}
