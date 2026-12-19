"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { forgetYouTube, getYouTubeSettings, updateYouTubeSettings } from "@/server/youtube/settings";
import { keepChannelTidy } from "@/server/youtube/agent";
import { setUpAdultChannel, undoWrongAdultSetup } from "@/server/youtube/adult-channel";
import { YOUTUBE_PRIVACY } from "@/lib/youtube-metadata";
import { DAILY_UPLOAD_CHOICES, dailyUploads } from "@/lib/youtube-pacing";

/** ADR-054: YouTube options (D-169: in the «Майстерня YouTube»): auto-upload and privacy of new lessons. */
export async function saveYouTubeOptions(form: FormData) {
  const { familyId } = await requireParentAccess();
  const privacy = z.enum(YOUTUBE_PRIVACY as [string, ...string[]]).parse(form.get("privacy")) as (typeof YOUTUBE_PRIVACY)[number];
  const daily = Number(form.get("daily"));
  const update = (DAILY_UPLOAD_CHOICES as readonly number[]).includes(daily) ? { dailyUploads: dailyUploads(daily) } : {};
  await updateYouTubeSettings(familyId, { auto: form.get("auto") === "on", privacy, ...update });
  revalidatePath("/parent/youtube");
}

/** D-232: «Оформити канал ще раз»: About, keywords and watermark of the adult courses channel. */
export async function setUpAdultYouTube() {
  const { familyId } = await requireParentAccess();
  await setUpAdultChannel(familyId, true);
  revalidatePath("/parent/youtube");
  redirect("/parent/youtube#adult-channel");
}

/** D-228: the adult courses channel has its own connection and its own «Відключити». */
export async function disconnectAdultYouTube() {
  const { familyId } = await requireParentAccess();
  // D-232a: a channel connected by mistake gets its own texts and watermark back.
  await undoWrongAdultSetup(await getYouTubeSettings(familyId, "adult").catch(() => null));
  await forgetYouTube(familyId, "adult");
  revalidatePath("/parent/youtube");
}

export async function disconnectYouTube() {
  const { familyId } = await requireParentAccess();
  await forgetYouTube(familyId);
  revalidatePath("/parent/youtube");
}

/** "Перевірити зараз": the same tidy-up the channel keeper runs every night (D-150). */
export async function tidyYouTubeChannel() {
  const { familyId } = await requireParentAccess();
  await keepChannelTidy(familyId);
  revalidatePath("/parent/youtube");
  redirect("/parent/youtube#youtube");
}
