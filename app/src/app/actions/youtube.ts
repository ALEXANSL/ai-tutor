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
import { after } from "next/server";
import { readNewsIssue, saveNewsIssue, saveNewsSettings } from "@/server/news/store";
import { runNewsStep, startNewsIssueNow } from "@/server/news/issue";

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

/** D-237: the weekly AI news issue on @AI-TUTOR-EDU switched on or off. */
export async function saveNewsOptions(form: FormData) {
  const { familyId } = await requireParentAccess();
  await saveNewsSettings(familyId, form.get("enabled") === "on", form.get("autoPublish") === "on");
  revalidatePath("/parent/youtube");
}

/** D-250: «Опублікувати» on a finished news video (Ukrainian and English) while the format is new. */
export async function approveNewsIssue(form: FormData) {
  const { familyId } = await requireParentAccess();
  const id = String(form.get("id") ?? "");
  const issue = id ? await readNewsIssue(familyId, id) : null;
  if (issue?.state === "review") {
    await saveNewsIssue(familyId, id, issue, { approvedAt: new Date().toISOString(), state: "uploading" });
    after(() => runNewsStep(familyId, id).then(() => undefined, error => console.error(`news upload deferred: ${(error as Error).message}`)));
  }
  revalidatePath("/parent/youtube");
  redirect("/parent/youtube#ai-news");
}

/** D-237: «Зробити випуск зараз» — the last seven days; the work goes on in the background (the tab may be closed). */
export async function makeNewsIssueNow() {
  const { familyId } = await requireParentAccess();
  const id = await startNewsIssueNow(familyId);
  after(() => runNewsStep(familyId, id).then(() => undefined, error => console.error(`news issue start deferred: ${(error as Error).message}`)));
  revalidatePath("/parent/youtube");
  redirect("/parent/youtube#ai-news");
}
