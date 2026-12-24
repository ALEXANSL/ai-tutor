"use client";
import { whyNotComparable, type NotComparable } from "@/lib/youtube-growth/contracts/report";
import { periodDays } from "@/lib/youtube-growth/contracts/period";
import type { Overview } from "@/lib/youtube-growth/contracts";
import { number, type View } from "@/lib/youtube-growth/view";
import { Field, Note, card, field } from "../ui";
import { METRIC_NAME, cellOf, show, type Section } from "./cells";
import { DayChart } from "./DayChart";

const TRAFFIC: Record<string, string> = {
  RELATED_VIDEO: "Пропоновані відео", YT_SEARCH: "Пошук YouTube", SUBSCRIBER: "Головна сторінка та підписки", YT_CHANNEL: "Сторінка каналу", PLAYLIST: "Плейлисти", YT_PLAYLIST_PAGE: "Сторінки плейлистів",
  EXT_URL: "Зовнішні сайти", NO_LINK_OTHER: "Прямі посилання й невідоме джерело", NO_LINK_EMBEDDED: "Вбудований плеєр", YT_OTHER_PAGE: "Інші сторінки YouTube", SHORTS: "Стрічка Shorts", SHORTS_CONTENT_LINKS: "Посилання із Shorts",
  NOTIFICATION: "Сповіщення", END_SCREEN: "Кінцеві заставки", HASHTAGS: "Хештеги", ADVERTISING: "Реклама", CAMPAIGN_CARD: "Картки кампаній", ANNOTATION: "Підказки у відео", SOUND_PAGE: "Сторінки звуків", VIDEO_REMIXES: "Ремікси відео", LIVE_REDIRECT: "Перехід із трансляції", PRODUCT_PAGE: "Сторінки товарів", PROMOTED: "Просування YouTube",
};
const WHY: Record<NotComparable, string> = {
  incomplete: "попередній період не порівнюємо: дані неповні", other_length: "періоди різної довжини", other_channel: "дані іншого каналу", other_source: "дані з іншого джерела", other_profile: "дані різного вигляду", too_old: "дані застаріли",
};
const CARDS = ["views", "minutesWatched", "subscribersGained", "averageViewDuration"] as const;

export function Failed({ section, what }: { section: Extract<Section, { state: "failed" }>; what: string }) {
  return <Note tone="warn" title={`${what}: немає даних`}>{section.error.message}</Note>;
}

export function OverviewPanel({ data, view, channel, onMetric, fetchedAt }: { data: Overview; view: View; channel: string; fetchedAt: string; onMetric?: (metric: View["metric"]) => void }) {
  const { summary, previous, days, traffic } = data.sections, count = periodDays(data.period);
  const now = summary.state === "ok" ? summary.report : null, before = previous.state === "ok" ? previous.report : null;
  const refused = now && before ? whyNotComparable(now, before, new Date(fetchedAt)) : null;
  const total = now && cellOf(now, now.rows[0], "views")?.value;
  return <div className="grid min-w-0 gap-4">
    {total === 0 && <Note title="За цей період переглядів не було">Це справжній нуль від YouTube, а не пропуск.</Note>}
    {summary.state === "failed" && <Failed section={summary} what="Підсумок" />}
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3">
      {summary.state === "ok" && CARDS.map(metric => {
        const value = cellOf(summary.report, summary.report.rows[0], metric)?.value ?? null, old = before ? cellOf(before, before.rows[0], metric)?.value ?? null : null;
        return <div key={metric} className={card}><dt className="text-[13px] font-bold text-p-muted">{METRIC_NAME[metric]}</dt><dd className="text-[26px] font-bold tabular-nums">{show(metric, value)}</dd>
          <dd className="text-[13px] text-p-muted">{value === null ? "Google не віддав цього числа." : refused ? WHY[refused] : old === null ? "попереднього періоду немає" : `попередні ${count} дн.: ${show(metric, old)}`}</dd></div>;
      })}
      <Reach section={data.sections.reach} />
    </dl>
    <section className={`${card} grid gap-3`}>
      <div className="flex flex-wrap items-end justify-between gap-3"><h3 className="text-lg font-bold">{METRIC_NAME[view.metric]} за днями</h3>
        {onMetric && <Field label="Показник"><select className={field} value={view.metric} onChange={e => onMetric(e.target.value as View["metric"])}>
          {(["views", "minutesWatched", "subscribersGained"] as const).map(m => <option key={m} value={m}>{METRIC_NAME[m]}</option>)}</select></Field>}</div>
      {days.state === "ok" ? <DayChart section={days} period={data.period} metric={view.metric} channel={channel} /> : <Failed section={days} what="Дні" />}
    </section>
    {traffic.state === "failed" ? <Failed section={traffic} what="Звідки приходять глядачі" /> : <Traffic report={traffic.report} />}
  </div>;
}

/**
 * Google describes CTR as a percentage, but does not say whether 0.7 means 0.7 % or 70 %. Above 1 there is no doubt,
 * so only such a value is shown until the numbers are compared with Studio.
 */
function Reach({ section }: { section: Overview["sections"]["reach"] }) {
  const read = (metric: "impressions" | "impressionsCtr") => section?.state === "ok" ? cellOf(section.report, section.report.rows[0], metric)?.value ?? null : null;
  const shown = read("impressions"), ctr = read("impressionsCtr"), unclear = ctr !== null && ctr > 0 && ctr <= 1;
  if (shown === null) return <div className={card}><dt className="text-[13px] font-bold text-p-muted">Покази й CTR обкладинок</dt><dd className="text-[26px] font-bold">—</dd>
    <dd className="text-[13px] text-p-muted">{section?.state === "failed" ? section.error.message : section ? "Google не віддав цих чисел за вибрані дні." : "Google не віддає їх застосунку. Дивись у YouTube Studio."}</dd></div>;
  return <div className={card}><dt className="text-[13px] font-bold text-p-muted">{METRIC_NAME.impressions}</dt><dd className="text-[26px] font-bold tabular-nums">{show("impressions", shown)}</dd>
    <dd className="text-[13px] text-p-muted">{ctr === null || unclear ? "CTR дивись у YouTube Studio." : `CTR обкладинок: ${show("impressionsCtr", ctr)}`}</dd></div>;
}

function Traffic({ report }: { report: Extract<Section, { state: "ok" }>["report"] }) {
  const rows = (report.profile === "traffic" ? report.rows : []).map(r => ({ code: r.trafficSource, views: cellOf(report, r, "views")?.value ?? null })), top = Math.max(1, ...rows.map(r => r.views ?? 0));
  return <section className={card}><h3 className="mb-2 text-lg font-bold">Звідки приходять глядачі</h3>
    {rows.length ? <ul>{rows.map(r => <li key={r.code} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 py-2 text-sm"><span>{TRAFFIC[r.code] ?? `Інше (${r.code})`}</span><span className="tabular-nums">{r.views === null ? "—" : `перегляди: ${number(r.views)}`}</span>
      <span aria-hidden="true" className="col-span-2 h-3 min-w-0.5 rounded-r bg-p-primary" style={{ width: `${(r.views ?? 0) / top * 100}%` }} /></li>)}</ul>
      : <p className="text-sm text-p-muted">{report.coverage ? "Google не назвав жодного джерела: переглядів не було або їх замало." : "Даних за ці дні ще немає."}</p>}
  </section>;
}
