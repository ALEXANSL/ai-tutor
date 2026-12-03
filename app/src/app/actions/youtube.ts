"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { currentGrade, forgetYouTube, getYouTubeSettings, openToken, updateYouTubeSettings } from "@/server/youtube/settings";
import { YouTubeError, youtubeAccessToken } from "@/server/youtube/client";
import { tidyChannel } from "@/server/youtube/channel";
import { YOUTUBE_PRIVACY } from "@/lib/youtube-metadata";

/** ADR-054: YouTube options in Settings: auto-upload and privacy of new lessons. */
export async function saveYouTubeOptions(form: FormData) {
  const { familyId } = await requireParentAccess();
  const privacy = z.enum(YOUTUBE_PRIVACY as [string, ...string[]]).parse(form.get("privacy")) as (typeof YOUTUBE_PRIVACY)[number];
  await updateYouTubeSettings(familyId, { auto: form.get("auto") === "on", privacy });
  revalidatePath("/parent/settings");
}

export async function disconnectYouTube() {
  const { familyId } = await requireParentAccess();
  await forgetYouTube(familyId);
  revalidatePath("/parent/settings");
}

/** "Навести порядок на каналі": text and marks only, nothing is deleted. */
export async function tidyYouTubeChannel() {
  const { familyId } = await requireParentAccess();
  const settings = await getYouTubeSettings(familyId);
  const refresh = settings && openToken(settings.token);
  if (!settings || !refresh) redirect("/parent/settings?youtube_error=revoked#youtube");
  let query: string;
  try {
    const r = await tidyChannel(await youtubeAccessToken(refresh), familyId, settings, await currentGrade(familyId));
    query = `youtube_tidy=${[r.videos, r.descriptionsAdded, r.playlistsRenamed, r.markedForKids, r.section ? 1 : 0, r.failed].join("-")}${r.problem ? `&youtube_problem=${encodeURIComponent(r.problem)}` : ""}`;
  } catch (error) {
    console.error(`youtube tidy failed: ${(error as Error).message}`);
    const code = error instanceof YouTubeError ? error.code : "failed";
    query = `youtube_error=${code === "quota" ? "quota" : code === "revoked" ? "revoked" : "tidy"}&youtube_problem=${encodeURIComponent(((error as Error).message || "").slice(0, 200))}`;
  }
  redirect(`/parent/settings?${query}#youtube`);
}
