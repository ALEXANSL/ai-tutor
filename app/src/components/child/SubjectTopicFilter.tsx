"use client";

import { useEffect, useState } from "react";

/** D-170: quick filters on the subject page, so the child finds a narrated presentation or a video
 * without scrolling the whole list. Cards carry `data-has` flags; CSS in globals.css hides the rest. */
export const TOPIC_FILTERS = {
  deck: "🔊 Презентації з озвучкою",
  video: "🎬 З відео",
  audio: "🎧 Аудіо",
  extended: "📖 Розширені уроки",
} as const;
export type TopicFilter = keyof typeof TOPIC_FILTERS;

const chip = "inline-flex min-h-11 items-center rounded-full border-2 px-4 text-sm font-bold";

export function SubjectTopicFilter({ counts, total, initial, children }: { counts: Partial<Record<TopicFilter, number>>; total: number; initial?: string; children: React.ReactNode }) {
  const available = (Object.keys(TOPIC_FILTERS) as TopicFilter[]).filter(key => (counts[key] ?? 0) > 0);
  const [filter, setFilter] = useState<TopicFilter | "all">(available.includes(initial as TopicFilter) ? initial as TopicFilter : "all");
  useEffect(() => {
    const url = new URL(window.location.href);
    if (filter === "all") url.searchParams.delete("show"); else url.searchParams.set("show", filter);
    window.history.replaceState(window.history.state, "", url);
  }, [filter]);
  return <div data-topic-filter={filter}>
    {available.length > 0 && <div role="group" aria-label="Показати уроки" className="mb-4 flex flex-wrap gap-2">
      <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")} className={`${chip} ${filter === "all" ? "border-primary bg-primary text-white" : "border-line bg-surface"}`}>Усі уроки ({total})</button>
      {available.map(key => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`${chip} ${filter === key ? "border-primary bg-primary text-white" : "border-line bg-surface"}`}>{TOPIC_FILTERS[key]} ({counts[key]})</button>)}
    </div>}
    {children}
  </div>;
}
