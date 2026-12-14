/**
 * D-192 (channel statistics 15.11–13.12.2026): lessons went to the channel in bursts — 17–20 new
 * videos a day on 4, 8 and 9 December, then two a day. A video uploaded on a 20-video day got
 * 2.9 views, on an 8-video day 13; after the bursts the channel had nothing new and daily views
 * fell from 103 to 33. New lesson videos now go up evenly: at most the parent's daily number
 * (default DAILY_LESSON_UPLOADS) in any 24 hours, the rest wait their turn in the queue. Pure functions, no I/O.
 */
export const DAILY_LESSON_UPLOADS = 6;
/** Choices in the channel settings (Alex 2026-12-14: «підвищ ліміт в додатку»); 0 = no limit of ours.
 * A YouTube upload costs 1,600 of the channel's 10,000 daily API units, so about 6 a day is YouTube's own ceiling. */
export const DAILY_UPLOAD_CHOICES = [2, 4, 6, 10, 0] as const;
export const dailyUploadLabel = (n: number) => n === 0 ? "Без обмеження (YouTube сам пропускає близько 6 на добу)" : `До ${n} нових уроків на добу`;
/** The parent's choice, or the default. */
export const dailyUploads = (chosen: number | undefined) => chosen !== undefined && (DAILY_UPLOAD_CHOICES as readonly number[]).includes(chosen) ? chosen : DAILY_LESSON_UPLOADS;
const WINDOW_MS = 24 * 3600_000;
/** How many upload times are remembered (enough for any window). */
export const UPLOADS_KEPT = 20;

/** Milliseconds until the next new lesson video may be uploaded; 0 = now. */
export function uploadWaitMs(recent: readonly string[] | undefined, now = Date.now(), cap = DAILY_LESSON_UPLOADS) {
  if (cap <= 0) return 0;
  const times = (recent ?? []).map(t => Date.parse(t)).filter(t => Number.isFinite(t) && t <= now && now - t < WINDOW_MS).sort((a, b) => a - b);
  if (times.length < cap) return 0;
  // The (cap)-th newest upload leaves the window first; a minute of margin.
  return times[times.length - cap]! + WINDOW_MS - now + 60_000;
}

/** The remembered upload times after one more upload at `now`. */
export function withUpload(recent: readonly string[] | undefined, now = Date.now()) {
  return [...(recent ?? []), new Date(now).toISOString()].slice(-UPLOADS_KEPT);
}

/** What the parent sees on the lesson while it waits (in the family's time zone). */
export function waitNote(waitMs: number, timeZone: string, now = Date.now(), cap = DAILY_LESSON_UPLOADS) {
  const at = new Date(now + waitMs).toLocaleString("uk-UA", { timeZone, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return `Чекає своєї черги: на канал виходить до ${cap} нових уроків на добу, щоб нові відео з'являлися щодня. Вийде близько ${at}.`;
}
