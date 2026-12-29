import type { Kind } from "./contracts";
import { requestedPeriodSchema, addDays, type Period } from "./contracts/period";

/** What the address of the center says. Everything in it is checked, and none of it is private. */
export const CHANNELS = ["kids", "adult", "both"] as const, TABS = ["overview", "videos", "decisions", "topics", "team", "reports", "sources"] as const;
export const SPANS = ["7", "28", "90", "own"] as const, METRICS = ["views", "minutesWatched", "subscribersGained"] as const;
export const FORMATS = ["", "long", "short", "unknown"] as const, SORTS = ["views", "minutesWatched", "title"] as const, LANGS = ["", "uk", "en"] as const;
export type View = {
  kind: (typeof CHANNELS)[number]; tab: (typeof TABS)[number]; video: string;
  /** The idea to open on «Теми». */
  topic: string;
  /** What the team on «Просування» is asked for: the channel's plan, or the next course (D-263). */
  goal: "" | "course";
  span: (typeof SPANS)[number]; from: string; to: string; metric: (typeof METRICS)[number];
  format: (typeof FORMATS)[number]; sort: (typeof SORTS)[number];
  /** A subject or a course, `-` for videos without one. */
  group: string; lang: (typeof LANGS)[number];
};
const DEFAULTS: View = { kind: "kids", tab: "overview", video: "", topic: "", goal: "", span: "28", from: "", to: "", metric: "views", format: "", sort: "views", group: "", lang: "" };

const pick = <T extends string>(allowed: readonly T[], value: string | null, fallback: T): T => allowed.find(a => a === value) ?? fallback;
export function readView(q: { get(name: string): string | null }): View {
  const kind = pick(CHANNELS, q.get("kind"), DEFAULTS.kind), date = (name: string) => /^\d{4}-\d{2}-\d{2}$/.exec(q.get(name) ?? "")?.[0] ?? "";
  const tab = kind === "both" ? "overview" : pick(TABS, q.get("tab"), DEFAULTS.tab);
  return {
    kind, tab, video: (tab === "videos" || tab === "decisions") && /^[\w-]{11}$/.test(q.get("video") ?? "") ? q.get("video")! : "",
    topic: tab === "topics" && /^[\da-f-]{36}$/.test(q.get("topic") ?? "") ? q.get("topic")! : "",
    goal: kind === "adult" && tab === "team" ? pick(["", "course"], q.get("goal"), "") : "",
    span: pick(SPANS, q.get("span"), DEFAULTS.span), from: date("from"), to: date("to"), metric: pick(METRICS, q.get("metric"), DEFAULTS.metric),
    format: pick(FORMATS, q.get("format"), DEFAULTS.format), sort: pick(SORTS, q.get("sort"), DEFAULTS.sort),
    group: (q.get("group") ?? "").slice(0, 200), lang: pick(LANGS, q.get("lang"), DEFAULTS.lang),
  };
}

export const GROWTH_PATH = "/parent/youtube-growth";
export function viewHref(view: View): string {
  const q = new URLSearchParams();
  for (const key of Object.keys(DEFAULTS) as (keyof View)[]) if (view[key] !== DEFAULTS[key]) q.set(key, view[key]);
  return q.size ? `${GROWTH_PATH}?${q}` : GROWTH_PATH;
}
/** Another channel keeps the dates and the metric. A video, a filter and an order never cross over. */
export const toChannel = (v: View, kind: View["kind"]): View =>
  ({ ...DEFAULTS, kind, tab: kind === "both" ? "overview" : v.tab, span: v.span, from: v.from, to: v.to, metric: v.metric });

/** Google needs up to three days for a full day. A ready-made period ends where the numbers usually are, so it can be compared.
 * The server moves it on when Google already has newer days (`latest` in read/overview.ts). */
const READY_LAG_DAYS = 2;
export type PeriodChoice = { ok: true; period: Period } | { ok: false; why: string };
export function choosePeriod(v: Pick<View, "span" | "from" | "to">, lastDay: string): PeriodChoice {
  const ready = addDays(lastDay, -READY_LAG_DAYS);
  if (v.span !== "own") return { ok: true, period: { from: addDays(ready, 1 - Number(v.span)), to: ready } };
  if (!v.from || !v.to) return { ok: false, why: "Вкажи обидві дати." };
  if (v.from > v.to) return { ok: false, why: "Початок пізніше за кінець." };
  if (v.to > lastDay) return { ok: false, why: `Google ще не має даних за ці дні. Останній завершений день: ${dayName(lastDay)}` };
  const period = requestedPeriodSchema.safeParse({ from: v.from, to: v.to });
  return period.success ? { ok: true, period: period.data } : { ok: false, why: "Найбільше 90 днів. Скороти період." };
}

const DAY = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", timeZone: "UTC" }), NUMBER = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 });
/** A YouTube day is a calendar date without a time zone, so it is written out as it is. */
export const dayName = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`));
export const number = (value: number) => NUMBER.format(value);
export const length = (seconds: number) => { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
export const CHANNEL_NAME: Record<Kind, string> = { kids: "Дитячий канал", adult: "Дорослі курси" };
