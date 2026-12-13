import Link from "next/link";
import { studioActive, studioStateLabels } from "@/lib/studio";
import type { StudioCatalogItem, StudioCatalogTopic } from "@/server/studio/catalog";
import { StudioAccessButton } from "./StudioAccessButton";
import { withReturnTo } from "@/lib/return-to";

const formatLabel: Record<StudioCatalogItem["format"], string> = {
  presentation: "Озвучена презентація", practice: "Текстова практика й тести", combo: "Урок і презентація", text: "Текстовий урок",
};


function VersionDetails({ item, latest, dateFormat, from }: { item: StudioCatalogItem; latest: boolean; dateFormat: Intl.DateTimeFormat; from: string | null }) {
  const stateLabel = item.format === "presentation" && item.state === "ready" ? "Передано до презентацій" : studioStateLabels[item.state];
  return <>
    <p className="text-xs font-semibold text-p-muted">
      {item.visible ? "Доступна дитині" : item.published ? "Доступ дитини вимкнено" : stateLabel}
      {item.visible && item.state !== "published" && ` · ${studioStateLabels[item.state]}`}
      {latest && " · Найновіша"}
    </p>
    <p className="text-sm text-p-muted">
      {formatLabel[item.format]} · Створено <time dateTime={item.createdAt}>{dateFormat.format(new Date(item.createdAt))}</time>
      {item.lessonCount > 1 && ` · Уроків: ${item.lessonCount}`}{ ` · враховано $${item.spentUsd.toFixed(3)}` }
    </p>
    <div className="flex flex-wrap gap-3">
      <Link href={withReturnTo(`/parent/studio/${item.id}`, from)} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Відкрити</Link>
      {["ready", "needs_changes", "published", "withdrawn"].includes(item.state) && item.format !== "presentation" &&
        <Link href={withReturnTo(`/parent/studio/${item.id}?edit=1`, from)} className="inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold">Редагувати</Link>}
      {item.published && <StudioAccessButton id={item.id} revision={item.revision} visible={item.visible} disabled={studioActive(item.state)} />}
    </div>
  </>;
}

export function StudioCatalogCard({ topic, timeZone, from = null }: { topic: StudioCatalogTopic; timeZone: string; from?: string | null }) {
  const dateFormat = new Intl.DateTimeFormat("uk-UA", { dateStyle: "medium", timeStyle: "short", timeZone });
  const { primary, versions } = topic;
  const latest = versions[0]!;
  const visibleCount = versions.filter(version => version.visible).length;
  const others = versions.filter(version => version.id !== primary.id && version.id !== latest.id);
  return <li className="min-w-0 space-y-3 rounded-2xl border border-p-line bg-p-surface p-5">
    <h3 className="break-words text-lg font-bold">{primary.title}</h3>
    {visibleCount > 1 && <p className="text-sm font-semibold">Дитині доступно версій: {visibleCount}</p>}
    <VersionDetails dateFormat={dateFormat} item={primary} latest={primary.id === latest.id} from={from} />
    {primary.id !== latest.id && <div className="space-y-2 rounded-xl border border-p-line p-3"><VersionDetails dateFormat={dateFormat} item={latest} latest from={from} /></div>}
    {others.length > 0 && <details className="rounded-xl border border-p-line p-3">
      <summary className="cursor-pointer text-sm font-bold">Інші версії ({others.length})</summary>
      <ul className="mt-3 space-y-3">{others.map(item => <li key={item.id} className="space-y-2 border-t border-p-line pt-3">
        <VersionDetails dateFormat={dateFormat} item={item} latest={false} from={from} />
      </li>)}</ul>
    </details>}
  </li>;
}
