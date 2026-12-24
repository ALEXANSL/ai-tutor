import { z } from "zod";

/** YouTube reports count calendar days in Pacific time, daylight saving included. */
export const YOUTUBE_TIMEZONE = "America/Los_Angeles";
export const MAX_PERIOD_DAYS = 90;
const DAY_MS = 86_400_000;

/** A calendar date with no time of day. Date maths on it is never affected by a clock change. */
export const calendarDate = z.iso.date();
export const periodSchema = z.strictObject({ from: calendarDate, to: calendarDate })
  .refine(p => p.from <= p.to, "period ends before it starts");
export type Period = z.infer<typeof periodSchema>;

const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date: string, days: number) => new Date(toMs(date) + days * DAY_MS).toISOString().slice(0, 10);
/** Both ends included. */
export const periodDays = (p: Period) => Math.round((toMs(p.to) - toMs(p.from)) / DAY_MS) + 1;
export const listDays = (p: Period) => Array.from({ length: periodDays(p) }, (_, i) => addDays(p.from, i));
export const contains = (outer: Period, inner: Period) => outer.from <= inner.from && inner.to <= outer.to;
export const samePeriod = (a: Period, b: Period) => a.from === b.from && a.to === b.to;
export const previousPeriod = (p: Period): Period => ({ from: addDays(p.from, -periodDays(p)), to: addDays(p.from, -1) });

/** What a browser may ask for. */
export const requestedPeriodSchema = periodSchema.refine(p => periodDays(p) <= MAX_PERIOD_DAYS, "period is longer than 90 days");

/** The calendar day at YouTube in that moment. */
export function youtubeDay(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: YOUTUBE_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
/** The latest day that is over at YouTube. Its data can still arrive later. */
export const lastFinishedDay = (now: Date): string => addDays(youtubeDay(now), -1);
export const lastDays = (days: number, now: Date): Period => {
  const to = lastFinishedDay(now);
  return { from: addDays(to, 1 - days), to };
};
