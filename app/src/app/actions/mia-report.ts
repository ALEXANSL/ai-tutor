"use server";

import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { requireParentAccess } from "@/server/auth/guards";
import { ADULT_CHANNEL_ID } from "@/lib/adult-channel";
import { getYouTubeSettings, type YouTubeChannelKind } from "@/server/youtube/settings";

export async function channelReport(scope: "both" | YouTubeChannelKind) {
  const { familyId } = await requireParentAccess();
  if (scope !== "both" && scope !== "kids" && scope !== "adult") throw new Error("Invalid channel");
  async function describe(kind: YouTubeChannelKind) {
    const label = kind === "kids" ? "Дитячий канал" : "Дорослий канал";
    const unavailable = label + " — немає підтверджених даних про підключення.";
    try {
      const data = await getYouTubeSettings(familyId, kind);
      if (!data || (kind === "adult" && data.channelId !== ADULT_CHANNEL_ID)) return unavailable;
      if (kind === "adult") {
        const queued = Object.values(data.courses ?? {}).reduce((n, course) => n + course.queue.length, 0);
        return label + " — у черзі на завантаження модулів курсу: " + queued + ".";
      }
      const times = (data.uploads ?? []).map(x => Date.parse(x)).filter(Number.isFinite);
      const last = times.length ? new Date(Math.max(...times)).toLocaleDateString("uk-UA", { timeZone: await getFamilyTimezone(forFamily(familyId)) }) : null;
      return label + " — автозавантаження уроків " + (data.auto ? "увімкнене." : "вимкнене.") +
        (last ? " Останнє зафіксоване завантаження уроку — " + last + "." : " Дати останнього завантаження немає.") +
        (data.upkeep?.error ? " Остання перевірка завершилася з помилкою." : "");
    } catch {
      return unavailable;
    }
  }
  const lines = scope === "both" ? await Promise.all([describe("kids"), describe("adult")]) : [await describe(scope)];
  return "За записами майстерні YouTube.\n" + lines.join("\n");
}
