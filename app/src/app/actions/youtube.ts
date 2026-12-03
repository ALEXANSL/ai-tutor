"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { forgetYouTube, updateYouTubeSettings } from "@/server/youtube/settings";
import { keepChannelTidy } from "@/server/youtube/agent";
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

/** "Перевірити зараз": the same tidy-up the channel keeper runs every night (D-150). */
export async function tidyYouTubeChannel() {
  const { familyId } = await requireParentAccess();
  await keepChannelTidy(familyId);
  revalidatePath("/parent/settings");
  redirect("/parent/settings#youtube");
}
