"use client";
import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ConnectionView, Kind, VideoLink } from "@/lib/youtube-growth/contracts";
import { CHANNEL_NAME, choosePeriod, dayName, readView, toChannel, viewHref, type PeriodChoice, type View } from "@/lib/youtube-growth/view";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { ConnectionNote } from "@/components/youtube-growth/connections/Connection";
import { Sources } from "@/components/youtube-growth/connections/Sources";
import { OverviewPanel } from "@/components/youtube-growth/dashboard/OverviewPanel";
import { VideoDetail, Videos, type LinkTo } from "@/components/youtube-growth/dashboard/Videos";
import { Decisions } from "@/components/youtube-growth/editorial/Decisions";
import { CourseChoice } from "@/components/youtube-growth/promo/CourseChoice";
import { PromoTeam } from "@/components/youtube-growth/promo/PromoTeam";
import { Reports } from "@/components/youtube-growth/reports/Reports";
import { Topics } from "@/components/youtube-growth/research/Topics";
import { Field, Note, button, chosenButton, field } from "@/components/youtube-growth/ui";
import { useOverview } from "@/components/youtube-growth/useOverview";

const COOLDOWN_SECONDS = 60;
const CHANNEL_TABS = [["kids", "Дитячий канал"], ["adult", "Дорослі курси"], ["both", "Обидва поруч"]] as const;
const TAB_NAMES = [["overview", "Огляд"], ["videos", "Відео"], ...(GROWTH_FLAGS.editorial ? [["decisions", "Рішення"] as const] : []), ["topics", "Теми"], ...(GROWTH_FLAGS.team ? [["team", "Просування"] as const] : []), ...(GROWTH_FLAGS.reports ? [["reports", "Звіти"] as const] : []), ["sources", "Джерела"]] as const;
const SPAN_NAMES = [["7", "7 днів"], ["28", "28 днів"], ["90", "90 днів"], ["own", "Власні дати"]] as const;
type Connections = Record<Kind, ConnectionView | null>;

/** `pushState` keeps the page mounted: the back button works and moving between sections asks Google nothing. */
const open = (view: View, replace = false) => window.history[replace ? "replaceState" : "pushState"](null, "", viewHref(view));

export function GrowthCenter({ connections, lastDay, timeZone, news }: { connections: Connections; lastDay: string; timeZone: string; news: { ok: boolean; kind: Kind | null; text: string } | null }) {
  const view = readView(useSearchParams()), chosen = choosePeriod(view, lastDay), router = useRouter();
  const [said, setSaid] = useState(news), refresh = useCallback(() => router.refresh(), [router]);
  const link = (next: View) => ({ href: viewHref(next), onClick: (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault(); setSaid(null); open(next);
  } });
  const change = (patch: Partial<View>) => open({ ...view, ...patch }, true);
  const both = view.kind === "both", dates = view.tab === "overview" || view.tab === "videos";
  const when = (iso: string) => new Intl.DateTimeFormat("uk-UA", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const panel = (kind: Kind) => <ChannelPanel key={kind} kind={kind} connection={connections[kind]} view={view} chosen={chosen} lastDay={lastDay} compact={both} when={when} link={patch => link({ ...view, ...patch })} toVideos={link({ ...toChannel(view, kind), tab: "videos" })} change={change} onChanged={refresh} />;

  return <div className="grid min-w-0 gap-4">
    <h1 className="text-[24px] font-bold">Аналітика та розвиток</h1>
    {said && <div role="status"><Note tone={said.ok ? "ok" : "bad"} title={`${said.kind ? `${CHANNEL_NAME[said.kind]}: ` : ""}${said.ok ? "готово" : "не підключено"}`}>{said.text}</Note></div>}
    <nav aria-label="Канал" className="flex flex-wrap gap-2">{CHANNEL_TABS.map(([kind, name]) => <a key={kind} {...link(toChannel(view, kind))} aria-current={view.kind === kind ? "true" : undefined} className={view.kind === kind ? chosenButton : button}>{name}</a>)}</nav>
    {!both && <nav aria-label="Розділи" className="flex flex-wrap gap-x-5 border-b border-p-line">{TAB_NAMES.map(([tab, name]) => <a key={tab} {...link({ ...view, tab, video: "", topic: "" })} aria-current={view.tab === tab ? "page" : undefined} className={`inline-flex min-h-11 items-center border-b-[3px] text-sm font-bold ${view.tab === tab ? "border-p-primary" : "border-transparent text-p-muted"}`}>{name}</a>)}</nav>}
    {dates && <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))] gap-3">
      <Field label="Період"><select className={field} value={view.span} onChange={e => { const span = e.target.value as View["span"]; change(span === "own" && chosen.ok ? { span, ...chosen.period } : { span, from: "", to: "" }); }}>{SPAN_NAMES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></Field>
      {view.span === "own" && (["from", "to"] as const).map(end => <Field key={end} label={end === "from" ? "Від" : "До"}><input type="date" className={field} value={view[end]} max={lastDay} aria-invalid={!chosen.ok} aria-describedby={chosen.ok ? undefined : "growth-dates"} onChange={e => change({ [end]: e.target.value })} /></Field>)}
    </div>}
    {dates && !chosen.ok && <p id="growth-dates" role="alert" className="text-sm font-bold">⚠ {chosen.why}</p>}
    {both ? <><p className="text-sm text-p-muted">Ті самі дати для обох каналів. Числа не додаються: це різні аудиторії.</p>
      <div className="grid items-start gap-5 xl:grid-cols-2">{(["kids", "adult"] as const).map(kind => <section key={kind} aria-label={CHANNEL_NAME[kind]} className="grid min-w-0 gap-4"><h2 className="text-xl font-bold">{CHANNEL_NAME[kind]}</h2>{panel(kind)}</section>)}</div></> : panel(view.kind as Kind)}
  </div>;
}

function ChannelPanel({ kind, connection, view, chosen, lastDay, compact, when, link, toVideos, change, onChanged }: {
  kind: Kind; connection: ConnectionView | null; view: View; chosen: PeriodChoice; lastDay: string; compact: boolean; when: (iso: string) => string;
  link: LinkTo; toVideos: ReturnType<LinkTo>; change: (patch: Partial<View>) => void; onChanged: () => void;
}) {
  const connected = connection?.state === "connected";
  const reads = view.tab === "overview" || view.tab === "videos";
  // Opened straight on «Джерела» or «Рішення», the panel asks Google for nothing until the numbers are wanted.
  const [wanted, setWanted] = useState(reads);
  if (!wanted && reads) setWanted(true);
  // Side by side both channels keep exactly the same dates. One channel shows the newest days Google has.
  const latest = !compact && view.span !== "own";
  // The key's version is part of the question: numbers read with an erased key are not shown again.
  const { current, reload } = useOverview(kind, wanted && connected && chosen.ok ? chosen.period : null, connection?.version ?? "", latest);
  // The video just closed, so that its row in the list gets the focus back once.
  const [closed, setClosed] = useState(view.video);
  if (view.tab === "videos" && view.video && view.video !== closed) setClosed(view.video);
  if (closed && view.tab !== "videos") setClosed("");
  // A link changed on this very screen, until the numbers are read again.
  const [relinked, setRelinked] = useState<{ fetchedAt: string; links: VideoLink[] } | null>(null);
  const code = current.state === "failed" ? current.error.code : null;
  // Google or another tab ended the connection: the page asks for its real state and explains it.
  useEffect(() => { if (code && ["needs_auth", "not_connected", "wrong_channel", "version_conflict", "missing_scope", "signed_out"].includes(code)) onChanged(); }, [code, onChanged]);

  if (!connection) return <Note tone="bad" title="Не вдалося перевірити підключення" action={<button type="button" className={button} onClick={onChanged}>Спробувати ще раз</button>}>Застосунок не зміг прочитати свій запис про цей канал. Показників не показуємо.</Note>;
  if (view.tab === "sources") return <Sources key={kind} connection={connection} when={when} onChanged={onChanged} />;
  if (view.tab === "decisions") return GROWTH_FLAGS.editorial ? <Decisions key={`${kind}|${view.video}`} kind={kind} videoId={view.video} canManage={connection.canManage} when={when} link={link} /> : <Note title="Рішення поки недоступні">Цей розділ ще вимкнено.</Note>;
  if (view.tab === "topics") return <Topics key={kind} kind={kind} when={when} openId={view.topic} />;
  if (view.tab === "team") return GROWTH_FLAGS.team ? <div className="grid min-w-0 gap-4">
    {kind === "adult" && <nav aria-label="Завдання команди" className="flex flex-wrap gap-2">{([["", "Просунути канал"], ["course", "Обрати наступний курс"]] as const).map(([goal, name]) => <a key={goal} {...link({ goal })} aria-current={view.goal === goal ? "true" : undefined} className={view.goal === goal ? chosenButton : button}>{name}</a>)}</nav>}
    {kind === "adult" && view.goal === "course" ? <CourseChoice when={when} /> : <PromoTeam key={kind} kind={kind} when={when} link={link} />}
  </div> : <Note title="Просування поки недоступне">Цей розділ ще вимкнено.</Note>;
  if (view.tab === "reports") return GROWTH_FLAGS.reports ? <Reports key={kind} kind={kind} connection={connection} when={when} link={link} /> : <Note title="Звіти поки недоступні">Цей розділ ще вимкнено.</Note>;
  if (!connected) return <ConnectionNote connection={connection} />;
  if (!chosen.ok) return null;
  if (current.state === "loading") return <div aria-busy="true" className="grid gap-4"><p role="status">Отримуємо дані…</p>{[0, 1].map(i => <div key={i} className="h-24 rounded-2xl bg-p-line motion-safe:animate-pulse" />)}</div>;
  if (current.state === "failed") return <Note tone={code === "quota_exceeded" || code === "rate_limited" ? "warn" : "bad"} title="Показників зараз немає" action={current.error.retryable ? <Again seconds={current.error.retryAfterSeconds ?? 0} label="Спробувати ще раз" onClick={reload} /> : undefined}>{current.error.message} Нулі не показуємо, публікація уроків працює окремо.</Note>;

  const { meta } = current, { coverage } = meta, data = relinked?.fetchedAt === meta.fetchedAt ? { ...current.data, links: relinked.links } : current.data;
  return <div className="grid min-w-0 gap-4">
    <p className="text-sm"><b>Дані по {dayName(data.period.to)}.</b>{latest && data.period.to < lastDay && " Новіших днів Google ще не віддав: зазвичай він готує їх два-три дні. У YouTube Studio свіжі перегляди з’являються раніше."}</p>
    {meta.completeness !== "complete" && <Note tone="warn" title={coverage ? "Дані неповні" : "Даних за ці дні ще немає"}>{coverage
      ? `Числа нижче лише за дні, які вже віддав Google: ${dayName(coverage.from)} – ${dayName(coverage.to)}${coverage.missingDays.length ? ` (усередині бракує днів: ${coverage.missingDays.length})` : ""}, тому з попереднім періодом їх не порівнюємо.`
      : "YouTube готує статистику з затримкою до трьох днів. Вибери довший період або зайди пізніше."}</Note>}
    {view.tab === "overview" ? <OverviewPanel data={data} view={view} channel={CHANNEL_NAME[kind]} fetchedAt={meta.fetchedAt} onMetric={compact ? undefined : metric => change({ metric })} />
      : view.video ? <VideoDetail key={view.video} data={data} view={view} link={link} canManage={connection.canManage} onLinked={(id, next) => setRelinked({ fetchedAt: meta.fetchedAt, links: [...(data.links ?? []).filter(l => l.videoId !== id), ...(next ? [next] : [])] })} /> : <Videos data={data} view={view} link={link} change={change} focusId={closed} onFocused={() => setClosed("")} />}
    {compact && <p><a {...toVideos} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Відео каналу</a></p>}
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 text-[13px] text-p-muted">{dayName(data.period.from)} – {dayName(data.period.to)}, дні за часом YouTube (Каліфорнія). Джерело: YouTube Analytics, отримано {when(meta.fetchedAt)}.</p>
      <Again key={meta.fetchedAt} seconds={COOLDOWN_SECONDS} since={meta.fetchedAt} label="Оновити" onClick={reload} /></div>
  </div>;
}

/** A button that waits out the pause Google or our own limit asks for. */
function Again({ seconds, since, label, onClick }: { seconds: number; since?: string; label: string; onClick: () => void }) {
  const [until] = useState(() => (since ? Date.parse(since) : Date.now()) + seconds * 1000);
  const [left, setLeft] = useState(() => Math.max(0, Math.min(seconds, Math.ceil((until - Date.now()) / 1000))));
  useEffect(() => {
    if (left <= 0) return;
    const timer = setInterval(() => setLeft(Math.max(0, Math.min(seconds, Math.ceil((until - Date.now()) / 1000)))), 1000);
    return () => clearInterval(timer);
  }, [left, until, seconds]);
  return <button type="button" className={button} disabled={left > 0} onClick={onClick}>{left > 0 ? `${label} через ${left} с` : label}</button>;
}
