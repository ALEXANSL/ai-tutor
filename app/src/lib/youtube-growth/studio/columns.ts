import type { Metric } from "../contracts";

export type Column = "content" | "date" | "title" | "published" | "length" | Metric;
export type Language = "en" | "uk";
type Names = Record<Language, readonly string[]>;

/** Header names of Studio in both languages. A header we don't know is reported, never guessed. */
const NAMES: Partial<Record<Column, Names>> = {
  content: { en: ["content"], uk: ["контент", "вміст"] },
  date: { en: ["date"], uk: ["дата"] },
  title: { en: ["video title"], uk: ["назва відео"] },
  published: { en: ["video publish time"], uk: ["час публікації відео", "дата публікації відео"] },
  length: { en: ["duration"], uk: ["тривалість"] },
  views: { en: ["views"], uk: ["перегляди", "кількість переглядів"] },
  hoursWatched: { en: ["watch time (hours)"], uk: ["час перегляду (години)", "час перегляду (у годинах)", "тривалість перегляду (години)", "тривалість перегляду (у годинах)"] },
  averageViewDuration: { en: ["average view duration"], uk: ["середня тривалість перегляду"] },
  averageViewPercentage: { en: ["average percentage viewed (%)"], uk: ["середній відсоток перегляду (%)", "середній переглянутий відсоток (%)"] },
  subscribersStudio: { en: ["subscribers"], uk: ["підписники"] },
  impressions: { en: ["thumbnail impressions", "impressions"], uk: ["покази значків", "покази ескізів", "покази"] },
  impressionsCtr: {
    en: ["thumbnail click-through rate (%)", "impressions click-through rate (%)"],
    uk: ["рейтинг кліків значків (%)", "рейтинг кліків для значків (%)", "рейтинг кліків ескізів (%)", "рейтинг кліків для показів (%)", "ctr значків (%)", "ctr (%)"],
  },
};
const TOTAL = new Set(["total", "усього", "всього", "разом", "загалом"]);
const DIMENSIONS = new Set<Column>(["content", "date", "title", "published", "length"]);

export const plain = (text: string) => text.normalize("NFC").replace(/[\s\u00a0\u202f]+/g, " ").trim();
const known = new Map<string, { column: Column; language: Language }>(Object.entries(NAMES).flatMap(([column, names]) =>
  (["en", "uk"] as const).flatMap(language => names[language].map(name => [name, { column: column as Column, language }] as const))));
export const findColumn = (header: string) => known.get(plain(header).toLowerCase()) ?? null;
export const isTotal = (text: string) => TOTAL.has(plain(text).toLowerCase());
export const isMetric = (column: Column): column is Metric => !DIMENSIONS.has(column);

const MONTHS: Record<Language, readonly string[]> = {
  en: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"],
  uk: ["січ", "лют", "бер", "кві", "тра", "чер", "лип", "сер", "вер", "жов", "лис", "гру"],
};
/** A calendar day, or null when the text is not surely one. Such as 2026-12-03, Dec 3, 2026 or 3 груд. 2026 р. */
export function readDay(raw: string): string | null {
  const text = plain(raw).toLowerCase();
  let parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)?.slice(1).map(Number);
  const month = (language: Language, name: string) => MONTHS[language].findIndex(m => name.startsWith(m)) + 1;
  const en = /^([a-z]{3,9})\.? (\d{1,2}), (\d{4})$/.exec(text), uk = /^(\d{1,2}) ([а-яіїєґ]{3,9})\.? (\d{4})(?: ?р\.?)?$/.exec(text);
  if (en) parts = [Number(en[3]), month("en", en[1]!), Number(en[2])];
  if (uk) parts = [Number(uk[3]), month("uk", uk[2]!), Number(uk[1])];
  if (!parts) return null;
  const [y, m, d] = parts as [number, number, number], date = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}

/** Seconds from `600` or `0:10:00`. */
export function readLength(raw: string): number | null {
  const text = plain(raw);
  if (/^\d+$/.test(text)) return Number(text);
  const m = /^(?:(\d+):)?([0-5]?\d):([0-5]\d)$/.exec(text);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** `null` is an empty cell, `undefined` is text that is no number. A comma is a decimal sign only in a Ukrainian export. */
export function readNumber(raw: string, language: Language, metric: Metric): number | null | undefined {
  const text = plain(raw);
  if (text === "" || text === "—" || text === "-") return null;
  if (metric === "averageViewDuration") return readLength(text) ?? undefined;
  const bare = text.replace(/ ?%$/, "").replace(/^\u2212/, "-");
  const clean = language === "en"
    ? (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(bare) ? bare.replaceAll(",", "") : bare)
    : (/^-?\d{1,3}( \d{3})+([.,]\d+)?$/.test(bare) ? bare.replaceAll(" ", "") : bare).replace(",", ".");
  // Adding 0 turns a minus zero into a plain one.
  return /^-?\d+(\.\d+)?$/.test(clean) ? Number(clean) + 0 : undefined;
}
