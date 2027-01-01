import "server-only";
import sharp from "sharp";
import { z } from "zod";
import { LIGHT_MODEL, upgradeRoute } from "@/server/ai/model-upgrades";
import { callVisionStructured, defaultRouterDeps } from "@/server/ai/router";
import { AiNotConfiguredError, type ModelRoute } from "@/server/ai/types";
import { createServiceClient } from "@/server/supabase/clients";
import { forFamily } from "@/server/db/family-scope";
import type { LessonSlide } from "@/lib/lesson-slide-plan";
import { deckPromptSection } from "./team";
import { deckRetry } from "./retry";
import { loadDeckImage } from "./visuals";

/**
 * D-147: a cheap vision model looks at the picture actually placed on the slide before the voice is
 * recorded. D-265 (Alex 2026-12-30): it only reports. It used to correct the words to fit the picture,
 * and a wrong photo then spoiled the lesson («прірва, не як на цьому фото», «На зображенні показано
 * обкладинку книги Autumn Leaves»). Now the reviewer judges what was seen, and a wrong picture is
 * replaced or the slide rewritten by the editor (release-gate.ts). On any failure the slide goes on.
 */
export const DECK_LOOK_ROLE = "deck.look";
export const DECK_LOOKS_PER_STEP = 4;
const MODEL = LIGHT_MODEL;

export const lookSchema = z.object({
  /** What is really in the picture, in two to four Ukrainian sentences: the reviewer reads this. */
  seen: z.string(),
  matches: z.boolean(),
  /** D-268: which of the ordered things (mustShow) cannot be seen; empty when all are there. */
  missing: z.array(z.string()),
  /** D-267: letters, digits or scribbles that look like writing on a picture made by AI. */
  writing: z.boolean(),
  /** What does not agree with the slide's words; empty when everything does. */
  problem: z.string(),
});

async function lookRoute(familyId: string): Promise<ModelRoute> {
  const db = createServiceClient();
  const price = await db.from("model_prices").upsert({ provider: "openai", model: MODEL, input_usd_per_mtok: 0.1, output_usd_per_mtok: 0.5, cache_read_usd_per_mtok: 0.01, notes: "GPT-6 Luna list price checked 2026-12-22; deck picture check (D-147)." }, { onConflict: "provider,model", ignoreDuplicates: true });
  const seeded = await db.from("model_routes").upsert({
    family_id: familyId, role: DECK_LOOK_ROLE, primary_provider: "openai", primary_model: MODEL,
    fallback_provider: "anthropic", fallback_model: "claude-sonnet-5",
    params: { max_tokens: 2000, effort: "none", timeout_ms: 60_000, budget_policy: "primary" },
  }, { onConflict: "family_id,role", ignoreDuplicates: true });
  if (price.error || seeded.error) throw new AiNotConfiguredError("deck_look_route");
  const { data, error } = await forFamily(familyId).select("model_routes", "*").eq("role", DECK_LOOK_ROLE).maybeSingle<ModelRoute>();
  if (error || !data) throw new AiNotConfiguredError("deck_look_route_read");
  return upgradeRoute({ ...data, params: data.params ?? {} });
}

export const photoChoiceSchema = z.object({ photos: z.array(z.object({ n: z.number(), shows: z.string(), fits: z.boolean() })), best: z.number() });
/**
 * D-265: which of the found photos shows the very object the slide is about. The index of the best one,
 * -1 when none fits. A failed look takes none (D-266): the first file found by a word is how a music
 * trio came to stand for «торт на трьох».
 */
export async function choosePhoto(familyId: string, deckId: string, slide: LessonSlide, pictures: { title: string; bytes: Buffer }[]): Promise<number> {
  try {
    const route = await lookRoute(familyId);
    const documents = await Promise.all(pictures.map(async p => ({ mediaType: "image/jpeg" as const, data: (await sharp(p.bytes).resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString("base64") })));
    const answer = await callVisionStructured(DECK_LOOK_ROLE, {
      system: deckPromptSection("photo_choice"),
      prompt: JSON.stringify({ object: slide.photoQuery, ...(slide.mustShow?.length ? { mustShow: slide.mustShow } : {}), wanted: slide.imagePrompt ?? "", heading: slide.heading, takeaway: slide.takeaway, caption: slide.caption, narration: slide.narration, photos: pictures.map((p, i) => ({ n: i + 1, file: p.title })) }),
      schema: photoChoiceSchema, documents,
    }, { familyId, ref: { table: "jobs", id: deckId } }, { ...defaultRouterDeps, loadRoute: async () => route });
    const { best } = photoChoiceSchema.parse(answer.result);
    return pictures[Math.round(best) - 1] ? Math.round(best) - 1 : -1;
  } catch (error) {
    console.error(`deck photo choice skipped: ${(error as Error).message}`);
    return -1;
  }
}

/** Returns the slide with what its picture really shows, marked as looked. Its words are never changed here.
 * D-266: a failed look is not a passed one: a temporary failure is thrown, so the step is tried again;
 * only after `giveUp` does the slide go on unseen (the finished slide is still looked at before the voice). */
export async function lookAtSlide(familyId: string, deckId: string, title: string, slide: LessonSlide, giveUp = true): Promise<LessonSlide> {
  const path = slide.visual?.path;
  if (!path || !["ai", "photo", "diagram"].includes(slide.visual?.kind ?? "")) return { ...slide, looked: true };
  try {
    const route = await lookRoute(familyId);
    const image = await loadDeckImage(path);
    const answer = await callVisionStructured(DECK_LOOK_ROLE, {
      system: deckPromptSection("look"),
      prompt: JSON.stringify({ lesson: title, mustShow: slide.mustShow ?? [], ordered: slide.visual?.kind === "photo" ? slide.photoQuery : slide.imagePrompt ?? "", kind: slide.visual?.kind === "photo" ? "фото" : "малюнок ШІ", heading: slide.heading, takeaway: slide.takeaway, caption: slide.caption, narration: slide.narration }),
      schema: lookSchema,
      documents: [{ mediaType: "image/jpeg", data: image.toString("base64") }],
    }, { familyId, ref: { table: "jobs", id: deckId } }, { ...defaultRouterDeps, loadRoute: async () => route });
    const { seen, matches, problem, writing, missing } = lookSchema.parse(answer.result);
    // Only things that were really ordered count: the check may not invent wishes of its own.
    const absent = slide.mustShow?.length ? missing.map(item => item.trim()).filter(item => slide.mustShow!.some(wanted => wanted.trim().toLowerCase() === item.toLowerCase())) : [];
    const scribbled = writing && slide.visual?.kind !== "photo", right = matches && !absent.length && !scribbled;
    const wrong = [matches ? "" : problem.trim(), absent.length ? `Не видно: ${absent.join("; ")}.` : "", scribbled ? "На малюнку є літери, числа або схожі на них знаки." : ""].filter(Boolean).join(" ");
    return { ...slide, looked: true, seen: seen.trim().slice(0, 900) || undefined, doubt: right ? undefined : wrong.slice(0, 400) || "Картинка не відповідає слайду.", ...(right ? { pictureOk: true } : {}) };
  } catch (error) {
    if (!giveUp && deckRetry(error, 0)) throw error;
    console.error(`deck look skipped: ${(error as Error).message}`);
    return { ...slide, looked: true };
  }
}
