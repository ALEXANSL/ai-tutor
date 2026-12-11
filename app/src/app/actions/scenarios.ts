"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireParentAccess } from "@/server/auth/guards";
import { kickEpisodeUpload } from "@/server/youtube/series-upload";
import { approveEpisodeUpload, updateSeriesBrief, clearSeriesWork, stopSeriesWork, createSeries, queueSeriesWork, setEpisodeVideo, updateEpisode, updateSeriesRequest } from "@/server/scenarios/service";
import { kickSeriesWork } from "@/server/scenarios/kick";
import { scenarioErrorText } from "@/server/scenarios/errors";
import { SCENARIO_MAX_EXTEND, SCENARIO_MAX_PREVIOUS, cleanVideoUrl, scenarioRequestSchema } from "@/lib/scenario-studio";

/** D-169 «Майстерня сценаріїв»: plain form actions; a problem comes back as ?error= on the same page. */
const uuid = z.string().uuid();
const page = (id: string) => `/parent/scenario-studio/${id}`;
const message = (e: unknown) => scenarioErrorText(e, true);

const readRequest = (form: FormData) => {
  const format = String(form.get("format") ?? "documentary");
  const age = String(form.get("age") ?? "10-14");
  const minutes = Number(form.get("minutes"));
  const minutesMax = Number(form.get("minutesMax") || minutes);
  return scenarioRequestSchema.safeParse({
    title: String(form.get("title") ?? ""), idea: String(form.get("idea") ?? ""),
    // kind/audience stay for older code paths; format and age are what the writer follows.
    kind: format === "cartoon" ? "cartoon" : "explainer", audience: age === "adult" ? "adults" : "kids", format, age,
    episodes: Number(form.get("episodes")), minutes, minutesMax: Math.max(minutes, minutesMax), sourceText: String(form.get("sourceText") ?? ""),
    notes: String(form.get("notes") ?? ""), consistent: form.get("consistent") === "1",
    continues: [...new Set(form.getAll("continues").map(String))].filter(v => uuid.safeParse(v).success).slice(0, SCENARIO_MAX_PREVIOUS),
  });
};

export async function createSeriesAction(form: FormData) {
  const { familyId } = await requireParentAccess();
  const parsed = readRequest(form);
  if (!parsed.success) redirect(`/parent/scenario-studio/new?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Перевір поля форми.")}`);
  const id = await createSeries(familyId, parsed.data);
  revalidatePath("/parent/scenario-studio");
  redirect(page(id));
}

/** Step 1 (≈ $0.04): analyse the request in the background before any plan. */
export async function analyzeSeriesAction(id: string) {
  return queueAndGo(id, { analyze: true }, "");
}

const lines = (form: FormData, key: string) => String(form.get(key) ?? "").split("\n").map(l => l.replace(/^[-•*\s]+/, "").trim()).filter(Boolean).slice(0, 30).map(l => l.slice(0, 500));

/** Free: Alex edits the analysis before the plan (one item per line). */
export async function updateBriefAction(id: string, form: FormData) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  let error = "";
  try {
    await updateSeriesBrief(familyId, id, { summary: String(form.get("summary") ?? "").trim().slice(0, 1500) || "—",
      facts: lines(form, "facts"), doubtful: lines(form, "doubtful"), must: lines(form, "must"), nice: lines(form, "nice"), later: lines(form, "later") });
  } catch (e) { error = message(e); }
  revalidatePath(page(id));
  redirect(error ? `${page(id)}?error=${encodeURIComponent(error)}#brief` : `${page(id)}?saved=1#brief`);
}

/** Free to queue: the plan is written in the background (≈ $0.01); the page may be closed. */
export async function planSeriesAction(id: string) {
  return queueAndGo(id, { plan: true }, "");
}

/** One script (the button beside an episode) — the same background queue as a bulk launch. */
export async function writeEpisodeAction(id: string, index: number) {
  return queueAndGo(id, { episodes: [z.number().int().min(0).max(50).parse(index)] }, `#e${index + 1}`);
}

/** Alex 2026-12-08: tick several episodes and write them all at once. */
export async function bulkWriteAction(id: string, form: FormData) {
  const indexes = form.getAll("i").map(v => Number(v)).filter(n => Number.isInteger(n) && n >= 0 && n <= 50);
  return queueAndGo(id, { episodes: indexes }, "");
}

const extendForm = z.object({ count: z.number().int().min(1).max(SCENARIO_MAX_EXTEND), wish: z.string().trim().max(2000), write: z.boolean() });

/** Alex 2026-12-08: more episodes after the existing ones; the AI knows what the series already has. */
export async function extendSeriesAction(id: string, form: FormData) {
  const parsed = extendForm.safeParse({ count: Number(form.get("count")), wish: String(form.get("wish") ?? ""), write: form.get("write") === "1" });
  if (!parsed.success) redirect(`${page(id)}?error=${encodeURIComponent(`Можна додати від 1 до ${SCENARIO_MAX_EXTEND} серій за раз.`)}#add`);
  return queueAndGo(id, { extend: parsed.data }, "#add");
}

async function queueAndGo(id: string, ask: { analyze?: boolean; plan?: boolean; episodes?: number[]; extend?: { count: number; wish: string; write: boolean } }, at: string) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  let error = "";
  try { await queueSeriesWork(familyId, id, ask); kickSeriesWork(familyId, id); } catch (e) { error = message(e); }
  revalidatePath(page(id));
  redirect(error ? `${page(id)}?error=${encodeURIComponent(error)}${at}` : `${page(id)}#work`);
}

export async function stopWorkAction(id: string) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  await stopSeriesWork(familyId, id).catch(() => undefined);
  revalidatePath(page(id));
  redirect(page(id));
}

export async function clearWorkAction(id: string) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  await clearSeriesWork(familyId, id).catch(() => undefined);
  revalidatePath(page(id));
  redirect(page(id));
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

/** D-171b: the parent puts ONE episode's pasted video on YouTube (explicit; nothing goes up without it). */
export async function approveEpisodeUploadAction(id: string, index: number) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  const i = z.number().int().min(0).max(50).parse(index);
  if (await approveEpisodeUpload(familyId, id, i)) kickEpisodeUpload(familyId, id, i);
  revalidatePath(page(id));
  redirect(`${page(id)}#e${i + 1}`);
}

/** Free: change the brief and wishes of a series, before or after its plan. */
export async function updateSeriesAction(id: string, form: FormData) {
  const { familyId } = await requireParentAccess();
  uuid.parse(id);
  const parsed = readRequest(form);
  if (!parsed.success) redirect(`${page(id)}?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Перевір поля форми.")}`);
  parsed.data.continues = parsed.data.continues?.filter(other => other !== id);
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
