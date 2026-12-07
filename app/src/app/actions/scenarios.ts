"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { createSeries, planSeries, setEpisodeVideo, writeEpisode } from "@/server/scenarios/service";
import { cleanVideoUrl, scenarioRequestSchema } from "@/lib/scenario-studio";

/** D-167 «Майстерня сценаріїв»: plain form actions; a problem comes back as ?error= on the same page. */
const uuid = z.string().uuid();
const page = (id: string) => `/parent/scenario-studio/${id}`;
const message = (e: unknown) => {
  const text = e instanceof Error ? e.message : "";
  if (/budget|бюджет/i.test(text)) return "Бюджет ШІ на цей місяць вичерпано. Збільш його в «Бюджет і моделі».";
  return text && /[а-яіїєґ]/i.test(text) ? text : "ШІ не відповів вчасно. Спробуй ще раз — гроші за невдалу спробу не списуються двічі.";
};

export async function createSeriesAction(form: FormData) {
  const { familyId } = await requireParentAccess();
  const parsed = scenarioRequestSchema.safeParse({
    title: String(form.get("title") ?? ""), idea: String(form.get("idea") ?? ""), kind: form.get("kind"), audience: form.get("audience"),
    episodes: Number(form.get("episodes")), minutes: Number(form.get("minutes")), sourceText: String(form.get("sourceText") ?? ""),
  });
  if (!parsed.success) redirect(`/parent/scenario-studio/new?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Перевір поля форми.")}`);
  const id = await createSeries(familyId, parsed.data);
  revalidatePath("/parent/scenario-studio");
  redirect(page(id));
}

export async function planSeriesAction(id: string) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  let error = "";
  try { await planSeries(familyId, id); } catch (e) { error = message(e); }
  revalidatePath(page(id));
  redirect(error ? `${page(id)}?error=${encodeURIComponent(error)}` : page(id));
}

export async function writeEpisodeAction(id: string, index: number) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  let error = "";
  try { await writeEpisode(familyId, id, z.number().int().min(0).max(50).parse(index)); } catch (e) { error = message(e); }
  revalidatePath(page(id));
  redirect(error ? `${page(id)}?error=${encodeURIComponent(error)}#e${index + 1}` : `${page(id)}#e${index + 1}`);
}

export async function episodeVideoAction(id: string, index: number, form: FormData) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  const raw = String(form.get("url") ?? "");
  const url = cleanVideoUrl(raw);
  if (raw.trim() && !url) redirect(`${page(id)}?error=${encodeURIComponent("Встав посилання, що починається з https://")}#e${index + 1}`);
  await setEpisodeVideo(familyId, id, z.number().int().min(0).max(50).parse(index), url);
  revalidatePath(page(id));
  redirect(`${page(id)}#e${index + 1}`);
}
