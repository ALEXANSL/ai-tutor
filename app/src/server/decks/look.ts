import "server-only";
import { z } from "zod";
import { LIGHT_MODEL, upgradeRoute } from "@/server/ai/model-upgrades";
import { callVisionStructured, defaultRouterDeps } from "@/server/ai/router";
import { AiNotConfiguredError, type ModelRoute } from "@/server/ai/types";
import { createServiceClient } from "@/server/supabase/clients";
import { forFamily } from "@/server/db/family-scope";
import type { LessonSlide } from "@/lib/lesson-slide-plan";
import { deckPromptSection } from "./team";
import { loadDeckImage } from "./visuals";

/**
 * D-147: the narration is checked against the picture actually placed on the slide before the
 * voice is recorded. A picture model may draw a boy where the script said "this girl", two cards
 * instead of three, or no label at all; a cheap vision model looks at the final picture and
 * corrects only the words that contradict it. Never a hard stop: on any failure the slide keeps
 * its text (set-and-forget, studio-autonomy).
 */
export const DECK_LOOK_ROLE = "deck.look";
export const DECK_LOOKS_PER_STEP = 4;
const MODEL = LIGHT_MODEL;

export const lookSchema = z.object({
  /** What is really in the picture, in one or two Ukrainian sentences (kept for the review log). */
  seen: z.string(),
  matches: z.boolean(),
  narration: z.string(),
  caption: z.string(),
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

/** Accepts a corrected narration only when it is a light edit, not a rewrite or a cut. */
export function acceptLook(slide: Pick<LessonSlide, "narration" | "caption">, answer: z.infer<typeof lookSchema>) {
  if (answer.matches) return { narration: slide.narration, caption: slide.caption };
  const narration = answer.narration.trim(), caption = answer.caption.trim();
  const ratio = narration.length / Math.max(1, slide.narration.length);
  return {
    narration: narration && ratio >= 0.75 && ratio <= 1.3 ? narration : slide.narration,
    caption: caption && caption.length <= 300 ? caption : slide.caption,
  };
}

/** Returns the slide with narration and caption that agree with its picture, marked as looked. */
export async function lookAtSlide(familyId: string, deckId: string, title: string, slide: LessonSlide): Promise<LessonSlide> {
  const path = slide.visual?.path;
  if (!path || (slide.visual?.kind !== "ai" && slide.visual?.kind !== "photo")) return { ...slide, looked: true };
  try {
    const route = await lookRoute(familyId);
    const image = await loadDeckImage(path);
    const answer = await callVisionStructured(DECK_LOOK_ROLE, {
      system: deckPromptSection("look"),
      prompt: JSON.stringify({ lesson: title, heading: slide.heading, takeaway: slide.takeaway, caption: slide.caption, narration: slide.narration }),
      schema: lookSchema,
      documents: [{ mediaType: "image/jpeg", data: image.toString("base64") }],
    }, { familyId, ref: { table: "jobs", id: deckId } }, { ...defaultRouterDeps, loadRoute: async () => route });
    const fixed = acceptLook(slide, lookSchema.parse(answer.result));
    // D-158: the author's text is read as written; only the caption may follow the picture.
    if (slide.reading) return { ...slide, caption: fixed.caption, looked: true };
    return { ...slide, ...fixed, looked: true };
  } catch (error) {
    console.error(`deck look skipped: ${(error as Error).message}`);
    return { ...slide, looked: true };
  }
}
