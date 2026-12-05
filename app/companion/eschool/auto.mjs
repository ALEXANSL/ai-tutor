/** D-157: pure helpers of the daily automatic sync (tests: src/server/eschool/autoSync.test.ts). */

/** Monday of this week to Sunday of the next one (14 days, the diary reader's maximum), Kyiv time. */
export function syncRange(now) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kiev", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const monday = new Date(`${today}T12:00:00Z`); monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const start = monday.toISOString().slice(0, 10);
  monday.setUTCDate(monday.getUTCDate() + 13);
  return { start, end: monday.toISOString().slice(0, 10) };
}

/** A sync is due once 20 hours have passed since the last success; failed tries wait 30 minutes,
 * except when the parent has just opened the diary or paired the helper. */
export function syncDue(now, lastOk, lastTry, reason) {
  if (now - lastOk < 20 * 60 * 60 * 1000) return false;
  if (reason === "alarm" && now - lastTry < 30 * 60 * 1000) return false;
  if (reason === "diary" && now - lastTry < 20 * 1000) return false;
  return true;
}
