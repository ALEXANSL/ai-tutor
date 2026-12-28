import type { Overview, Report, Kind } from "./youtube-growth/contracts";
import { whyNotComparable } from "./youtube-growth/contracts/report";
import { periodDays } from "./youtube-growth/contracts/period";
import type { ChannelFocus } from "./mia-channels";

const RULES = new Intl.PluralRules("uk"), NUMBER = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
const DAY = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" });
const count = (n: number, one: string, few: string, many: string) => {
  const rule = RULES.select(n);
  return `${NUMBER.format(n)} ${rule === "one" ? one : rule === "few" ? few : many}`;
};
const views = (n: number) => count(n, "перегляд", "перегляди", "переглядів");
const day = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`));
const NAME: Record<Kind, string> = { kids: "Дитячий канал", adult: "Канал дорослих курсів" };
const SOURCE: Record<string, string> = {
  RELATED_VIDEO: "пропоновані відео", YT_SEARCH: "пошук YouTube", SUBSCRIBER: "головна сторінка та підписки", YT_CHANNEL: "сторінка каналу",
  PLAYLIST: "плейлисти", YT_PLAYLIST_PAGE: "сторінки плейлистів", EXT_URL: "інші сайти", NO_LINK_OTHER: "прямі посилання",
  NO_LINK_EMBEDDED: "вбудований плеєр", YT_OTHER_PAGE: "інші сторінки YouTube", SHORTS: "стрічка Shorts", SHORTS_CONTENT_LINKS: "посилання із Shorts",
  NOTIFICATION: "сповіщення", END_SCREEN: "кінцеві заставки", HASHTAGS: "хештеги",
};

type Metric = Report["columns"][number]["metric"];
function value(report: Report, row: Report["rows"][number] | undefined, metric: Metric): number | null {
  const at = report.columns.findIndex(c => c.metric === metric);
  return at < 0 ? null : row?.cells[at]?.value ?? null;
}
function watched(minutes: number) {
  return minutes < 60 ? count(Math.round(minutes), "хвилина", "хвилини", "хвилин") : count(Math.round(minutes / 60), "година", "години", "годин");
}

type Part = Exclude<ChannelFocus, "uploads">;
const sectionOf = ({ sections }: Overview, focus: Part) => focus === "summary" ? sections.summary : focus === "top" ? sections.videos : sections.traffic;
/** False when Google failed on the very part that was asked for. */
export const hasPart = (data: Overview, focus: Part) => sectionOf(data, focus).state === "ok";
const PARTIAL = " Дані за період ще неповні.";
const partialNote = (rows: (Report["rows"][number] | undefined)[]) => rows.some(row => row?.cells.some(cell => cell.quality === "partial")) ? PARTIAL : "";

/** One channel in words. Only numbers Google gave are said: a gap is named as a gap, never as a zero. */
export function describeChannel(data: Overview, focus: Part, now: Date): string {
  const { period, sections } = data, head = `${NAME[data.kind]}, з ${day(period.from)} до ${day(period.to)}. `;
  if (sections.days.state === "ok" && !sections.days.report.coverage) return head + "Google ще не віддав даних за ці дні.";
  if (focus === "summary") {
    if (sections.summary.state === "failed") return head + sections.summary.error.message;
    const report = sections.summary.report, row = report.rows[0];
    const before = sections.previous.state === "ok" && !whyNotComparable(report, sections.previous.report, now) ? sections.previous.report : null;
    const was = (metric: Metric) => {
      const old = before && value(before, before.rows[0], metric);
      return old === null ? "" : `, за попередні ${count(periodDays(period), "день", "дні", "днів")} було ${NUMBER.format(old)}`;
    };
    const total = value(report, row, "views"), minutes = value(report, row, "minutesWatched"), gained = value(report, row, "subscribersGained");
    const parts = [
      total === null ? "Кількості переглядів Google не віддав" : total === 0 ? "Переглядів не було" + was("views") : views(total) + was("views"),
      ...(minutes ? ["Загальний час перегляду — " + watched(minutes)] : []),
      gained === null ? "Кількості нових підписників Google не віддав" : gained === 0 ? "Нових підписників немає" + was("subscribersGained")
        : "Нових підписників — " + NUMBER.format(gained) + was("subscribersGained"),
    ];
    return head + parts.join(". ") + "." + partialNote([row]);
  }
  const section = sectionOf(data, focus);
  if (section.state === "failed") return head + section.error.message;
  const { report } = section;
  if (focus === "top") {
    const titles = new Map(data.cards.map(card => [card.videoId, card.title]));
    const rows = (report.profile === "video" ? report.rows : [])
      .map(row => ({ title: titles.get(row.videoId), n: value(report, row, "views") }))
      .filter((row): row is { title: string; n: number } => !!row.title && !!row.n).slice(0, 3);
    return head + (rows.length ? "Найбільше дивилися: " + rows.map(row => `«${row.title}» — ${views(row.n)}`).join("; ") + "." + partialNote(report.rows) : "Google не назвав відео з переглядами за ці дні.");
  }
  const rows = (report.profile === "traffic" ? report.rows : [])
    .map(row => ({ name: SOURCE[row.trafficSource] ?? "інші джерела", n: value(report, row, "views") }))
    .filter((row): row is { name: string; n: number } => !!row.n).slice(0, 3);
  return head + (rows.length ? "Глядачі приходять звідси: " + rows.map(row => `${row.name} — ${views(row.n)}`).join("; ") + "." + partialNote(report.rows) : "Google не назвав джерел за ці дні.");
}
