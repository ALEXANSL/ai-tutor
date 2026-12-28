"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { describeChannel, hasPart } from "@/lib/mia-channel-words";
import type { ChannelAsk } from "@/lib/mia-channels";
import { growthError, lastFinishedDay } from "@/lib/youtube-growth/contracts";
import { choosePeriod } from "@/lib/youtube-growth/view";
import { GrowthAuthError } from "@/server/youtube-growth/auth/google";
import { parseLatest, readOverview } from "@/server/youtube-growth/read/overview";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { requireParentAccess } from "@/server/auth/guards";
import { ADULT_CHANNEL_ID } from "@/lib/adult-channel";
import { getYouTubeSettings, type YouTubeChannelKind } from "@/server/youtube/settings";

const askSchema = z.strictObject({
  scope: z.enum(["kids", "adult", "both"]), span: z.enum(["7", "28", "90"]), focus: z.enum(["summary", "top", "traffic", "uploads"]),
});

/** `told` is false when no channel could be read, so nothing counts as already said. Said by the application itself: no model sees Google's numbers. */
export async function channelReport(input: ChannelAsk): Promise<{ text: string; told: boolean }> {
  const { familyId } = await requireParentAccess();
  const { scope, span, focus } = askSchema.parse(input);
  const kinds: YouTubeChannelKind[] = scope === "both" ? ["kids", "adult"] : [scope];
  if (focus === "uploads") return { text: await uploads(familyId, kinds), told: true };
  const now = new Date(), choice = choosePeriod({ span, from: "", to: "" }, lastFinishedDay(now));
  if (!choice.ok) return { text: choice.why, told: false };
  const latest = parseLatest(new URLSearchParams({ latest: "1" }), choice.period, now);
  let told = false;
  const lines = await Promise.all(kinds.map(async kind => {
    try {
      const { data } = await readOverview(familyId, kind, choice.period, fetch, latest);
      told ||= hasPart(data, focus);
      return describeChannel(data, focus, now);
    } catch (error) {
      const code = error instanceof GrowthAuthError ? error.code : "source_unavailable";
      console.error("mia channel report", { kind, code });
      return (kind === "kids" ? "Дитячий канал: " : "Канал дорослих курсів: ") + growthError(code, randomUUID()).message;
    }
  }));
  return { text: lines.join("\n"), told };
}

async function uploads(familyId: string, kinds: YouTubeChannelKind[]) {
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
  return "За записами майстерні YouTube.\n" + (await Promise.all(kinds.map(describe))).join("\n");
}
