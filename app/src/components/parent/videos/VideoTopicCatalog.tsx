import Link from "next/link";
import { filterVideoTopics, VIDEO_TOPIC_FILTERS, type VideoTopicFilter, type VideoTopicRow } from "@/lib/video-catalog";

const chip = "inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-bold";
const action = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";

/** Which lessons have a real video (Pictory or another upload), which have a Pictory prompt ready,
 * and which have only a presentation. Nature, geography and history come first. */
export function VideoTopicCatalog({ rows, filter }: { rows: VideoTopicRow[]; filter: VideoTopicFilter }) {
  const visible = filterVideoTopics(rows, filter);
  const count = (key: VideoTopicFilter) => filterVideoTopics(rows, key).length;
  return <section aria-label="Відео за уроками" className="mb-10 space-y-4">
    <h2 className="text-xl font-bold">Відео за уроками</h2>
    <p className="max-w-3xl text-sm text-p-muted">Справжнє відео (наприклад, з Pictory) — це окремий відеоурок, а не MP4 презентації. Як зробити: 1) «Промпт для Pictory» — програма готує сценарій за уроком (кілька центів, без кредитів Pictory); 2) вставте його в Pictory «Script to Video» і зробіть відео; 3) «Завантажити відео» — і дитина побачить його поруч з уроком. Природа, географія й історія показані першими: там відео допомагає найбільше.</p>
    <nav aria-label="Які уроки показати" className="flex flex-wrap gap-2">{(Object.keys(VIDEO_TOPIC_FILTERS) as VideoTopicFilter[]).map(key =>
      <Link key={key} href={`/parent/videos?show=${key}`} aria-current={filter === key ? "page" : undefined}
        className={`${chip} ${filter === key ? "border-p-primary text-p-primary" : "border-p-line"}`}>{VIDEO_TOPIC_FILTERS[key]} · {count(key)}</Link>)}</nav>
    {!visible.length ? <p className="rounded-2xl border border-p-line bg-p-surface p-5 text-sm">У цьому списку уроків немає.</p>
      : <ul className="grid gap-3 lg:grid-cols-2">{visible.slice(0, 120).map(row => <li key={row.topicId} className={`space-y-2 rounded-2xl border bg-p-surface p-4 ${row.priority && !row.videos ? "border-p-primary" : "border-p-line"}`}>
        <p className="text-xs font-bold uppercase tracking-wide text-p-primary">{row.subject}{row.priority && !row.videos ? " · варто зробити відео" : ""}</p>
        <h3 className="break-words font-bold">{row.title}</h3>
        <ul className="space-y-0.5 text-sm">
          <li>{row.videos ? `🎬 Справжнє відео: ${row.videos}` : "🎬 Справжнього відео ще немає"}</li>
          <li>{row.prompt ? "📝 Промпт для Pictory готовий" : "📝 Промпту для Pictory ще немає"}</li>
          {row.deck && <li className="text-p-muted">🎞 Презентація: {row.deck}</li>}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Link className={action} href={`/parent/subjects/${row.subjectId}/video-script?topic=${row.topicId}`}>{row.prompt ? "Відкрити промпт" : "Промпт для Pictory"}</Link>
          <Link className={action} href={`/parent/subjects/${row.subjectId}?video=${row.topicId}#videos`}>{row.videos ? "Додати ще відео" : "Завантажити відео"}</Link>
        </div>
      </li>)}</ul>}
    {visible.length > 120 && <p className="text-sm text-p-muted">Показано перші 120 з {visible.length}.</p>}
  </section>;
}
