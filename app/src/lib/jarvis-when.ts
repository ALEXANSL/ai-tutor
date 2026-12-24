import { normalize } from "./brainstorm-search";

/**
 * «Вчора», «минулого тижня», «у п'ятницю», «24 грудня»: the days a question is about, in the family's time zone.
 * Free rules, no AI. Only the past: discussions have no other days.
 */
export interface Period { /** First and last day, YYYY-MM-DD. */ from: string; to: string; /** The parent's own words. */ label: string; /** The question without them. */ rest: string; /** A day named by its date may also be the subject: «розклад на 11 січня». */ dated: boolean }

const DAY = 86_400_000;
const add = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const two = (n: number) => String(n).padStart(2, "0");
const month = (y: number, m: number): [string, string] => {
  const first = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  return [first, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)];
};
/** Monday is the first day of the week. */
const weekday = (day: string) => (new Date(day).getUTCDay() + 6) % 7;
export function localDay(at: string | Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

const NUMBERS: Record<string, number> = { один: 1, одну: 1, два: 2, дві: 2, пару: 2, три: 3, чотири: 4, "п'ять": 5, шість: 6, сім: 7, вісім: 8, "дев'ять": 9, десять: 10 };
const N = `(?:(\\d{1,2}|${Object.keys(NUMBERS).join("|")}) )?`;
const count = (s: string | undefined) => (s ? NUMBERS[s] ?? Number(s) : 1);
const UNIT = "(день|дня|дні|днів|тиждень|тижня|тижні|тижнів|місяць|місяця|місяці|місяців)";
const MONTHS = ["січ(?:ень|ня|ні)", "лют(?:ий|ого|ому)", "берез(?:ень|ня|ні)", "квіт(?:ень|ня|ні)", "трав(?:ень|ня|ні)", "черв(?:ень|ня|ні)", "лип(?:ень|ня|ні)", "серп(?:ень|ня|ні)", "верес(?:ень|ня|ні)", "жовт(?:ень|ня|ні)", "листопад(?:а|і)?", "груд(?:ень|ня|ні)"];
const MONTH = `(${MONTHS.join("|")})`;
const monthOf = (s: string) => MONTHS.findIndex(m => new RegExp(`^${m}$`, "u").test(s)) + 1;
const WEEKDAYS = ["понеділ(?:ок|ка)", "вівтор(?:ок|ка)", "серед[уи]", "четвер(?:га)?", "п'ятниц[юі]", "субот[уи]", "неділ[юі]"];
const YEAR = "(?: (20\\d\\d)(?: року| р\\.?)?)?";

type Days = [string, string] | null;
type Rule = [pattern: string, days: (m: RegExpMatchArray, today: string) => Days, dated?: boolean];
/** A date without a year is the last one that has already come. */
function date(today: string, d: number, m: number, y?: number): Days {
  const on = (year: number) => `${year}-${two(m)}-${two(d)}`;
  const valid = (day: string) => !Number.isNaN(Date.parse(day)) && new Date(day).getUTCDate() === d;
  const year = Number(today.slice(0, 4));
  const day = y ? on(y) : on(year) <= today ? on(year) : on(year - 1);
  return m >= 1 && m <= 12 && valid(day) ? [day, day] : null;
}
const RULES: Rule[] = [
  [`(20\\d\\d)-(\\d\\d)-(\\d\\d)`, (m, t) => date(t, +m[3]!, +m[2]!, +m[1]!), true],
  [`(\\d\\d)\\.(\\d\\d)\\.(20\\d\\d)`, (m, t) => date(t, +m[1]!, +m[2]!, +m[3]!), true],
  [`(\\d{1,2}) ${MONTH}${YEAR}`, (m, t) => date(t, +m[1]!, monthOf(m[2]!), m[3] ? +m[3] : undefined), true],
  [`(?:за|у|в) ${MONTH}${YEAR}`, (m, t) => {
    const n = monthOf(m[1]!), year = +t.slice(0, 4);
    return month(m[2] ? +m[2] : n <= +t.slice(5, 7) ? year : year - 1, n);
  }],
  ["(?:позавчора|позавчорашн\\p{L}+)", (_, t) => [add(t, -2), add(t, -2)]],
  ["(?:[ву]чора|[ву]чорашн\\p{L}+)", (_, t) => [add(t, -1), add(t, -1)]],
  ["(?:сьогодні|сьогоднішн\\p{L}+)", (_, t) => [t, t]],
  [`${N}${UNIT} тому`, (m, t) => {
    const n = count(m[1]);
    if (m[2]!.startsWith("д")) return [add(t, -n), add(t, -n)];
    // «Два тижні тому» is never an exact day.
    if (m[2]!.startsWith("т")) return [add(t, -7 * n - 3), add(t, -7 * n + 3)];
    return month(+t.slice(0, 4), +t.slice(5, 7) - n);
  }],
  [`(?:за )?останн(?:і|ій|іх|ього) ${N}${UNIT}`, (m, t) => {
    const n = count(m[1]) * (m[2]!.startsWith("д") ? 1 : m[2]!.startsWith("т") ? 7 : 30);
    return [add(t, 1 - n), t];
  }],
  ["(?:на |за )?(минул|цьо|поточн)\\p{L}+ (тиж(?:день|ня|ні)|місяц(?:ь|я|і)|ро(?:ку|ці)|рік)", (m, t) => {
    const back = m[1] === "минул" ? 1 : 0, y = +t.slice(0, 4);
    if (m[2]!.startsWith("т")) { const monday = add(t, -weekday(t) - 7 * back); return [monday, add(monday, 6)]; }
    return m[2]!.startsWith("м") ? month(y, +t.slice(5, 7) - back) : [`${y - back}-01-01`, `${y - back}-12-31`];
  }],
  [`(?:(?:у|в) (?:минул\\p{L}+ |цю |цей )?|минул\\p{L}+ |цього |цієї )(${WEEKDAYS.join("|")})`, (m, t) => {
    const n = WEEKDAYS.findIndex(w => new RegExp(`^${w}$`, "u").test(m[1]!));
    const day = add(t, -((weekday(t) - n + 7) % 7 || 7));
    return [day, day];
  }],
];
const COMPILED = RULES.map(([pattern, days, dated]) => ({ re: new RegExp(`(?<![\\p{L}\\p{N}.-])${pattern}(?![\\p{L}\\p{N}])`, "u"), days, dated: Boolean(dated) }));

export function whenIn(question: string, now: Date, timeZone: string): Period | null {
  const text = normalize(question).replace(/\s+/g, " ").trim(), today = localDay(now, timeZone);
  for (const { re, days, dated } of COMPILED) {
    const m = text.match(re), found = m && days(m, today);
    if (!m || !found || found[0] > today) continue;
    const rest = `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, " ").trim();
    return { from: found[0], to: found[1], label: m[0], rest, dated };
  }
  return null;
}

/** Whether a moment falls on these days for the family. */
export function during(p: Pick<Period, "from" | "to">, timeZone: string) {
  const early = add(p.from, -1), late = add(p.to, 1);
  return (at: string | undefined) => {
    if (!at) return false;
    // Most moments are far away, and only the near ones need the time zone.
    const rough = at.slice(0, 10);
    if (rough < early || rough > late) return false;
    const day = at.length === 10 ? at : localDay(at, timeZone);
    return day >= p.from && day <= p.to;
  };
}
