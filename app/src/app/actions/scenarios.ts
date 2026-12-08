"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { createSeries, planSeries, setEpisodeVideo, updateEpisode, updateSeriesRequest, writeEpisode } from "@/server/scenarios/service";
import { cleanVideoUrl, scenarioRequestSchema } from "@/lib/scenario-studio";

/** D-169 «Майстерня сценаріїв»: plain form actions; a problem comes back as ?error= on the same page. */
const uuid = z.string().uuid();
const page = (id: string) => `/parent/scenario-studio/${id}`;
const message = (e: unknown) => {
  const text = e instanceof Error ? e.message : "";
  if (/budget|бюджет/i.test(text)) return "Бюджет ШІ на цей місяць вичерпано. Збільш його в «Бюджет і моделі».";
  return text && /[а-яіїєґ]/i.test(text) ? text : "ШІ не відповів вчасно. Спробуй ще раз — гроші за невдалу спробу не списуються двічі.";
};

const readRequest = (form: FormData) => scenarioRequestSchema.safeParse({
  title: String(form.get("title") ?? ""), idea: String(form.get("idea") ?? ""), kind: form.get("kind"), audience: form.get("audience"),
  episodes: Number(form.get("episodes")), minutes: Number(form.get("minutes")), sourceText: String(form.get("sourceText") ?? ""),
  notes: String(form.get("notes") ?? ""),
});

export async function createSeriesAction(form: FormData) {
  const { familyId } = await requireParentAccess();
  const parsed = readRequest(form);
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

/** Free: change the brief and wishes of a series, before or after its plan. */
export async function updateSeriesAction(id: string, form: FormData) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  const parsed = readRequest(form);
  if (!parsed.success) redirect(`${page(id)}?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Перевір поля форми.")}`);
  let error = "";
  try { await updateSeriesRequest(familyId, id, parsed.data); } catch (e) { error = message(e); }
  revalidatePath(page(id));
  redirect(error ? `${page(id)}?error=${encodeURIComponent(error)}` : `${page(id)}?saved=1`);
}

const episodePatch = z.object({ title: z.string().trim().min(1, "Назва серії не може бути порожньою.").max(180), logline: z.string().trim().min(1, "Опиши зміст серії.").max(700), note: z.string().trim().max(2000) });

/** Free: change an episode's title, summary and remark before writing its script. */
export async function updateEpisodeAction(id: string, index: number, form: FormData) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  const at = `#e${index + 1}`;
  const parsed = episodePatch.safeParse({ title: String(form.get("title") ?? ""), logline: String(form.get("logline") ?? ""), note: String(form.get("note") ?? "") });
  if (!parsed.success) redirect(`${page(id)}?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Перевір поля.")}${at}`);
  let error = "";
  try { await updateEpisode(familyId, id, z.number().int().min(0).max(50).parse(index), parsed.data); } catch (e) { error = message(e); }
  revalidatePath(page(id));
  redirect(error ? `${page(id)}?error=${encodeURIComponent(error)}${at}` : `${page(id)}${at}`);
}
