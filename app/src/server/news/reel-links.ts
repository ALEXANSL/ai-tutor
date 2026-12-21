import "server-only";
import { createServiceClient } from "@/server/supabase/clients";
import { VIDEO_BUCKET } from "@/server/decks/video";
import { REEL_LANGS, type ReelLang } from "@/lib/news-reel";
import type { NewsIssue } from "./store";

/** D-250: one-hour links to the issues' finished videos for the parent's preview. */
export async function reelVideoLinks(issues: (NewsIssue & { id: string })[]): Promise<Record<string, Partial<Record<ReelLang, string>>>> {
  const out: Record<string, Partial<Record<ReelLang, string>>> = {};
  const storage = createServiceClient().storage.from(VIDEO_BUCKET);
  for (const issue of issues) {
    for (const lang of REEL_LANGS) {
      const path = issue.reels?.[lang]?.video?.path;
      if (!path) continue;
      const { data } = await storage.createSignedUrl(path, 3600).catch(() => ({ data: null }));
      if (data?.signedUrl) (out[issue.id] ??= {})[lang] = data.signedUrl;
    }
  }
  return out;
}
