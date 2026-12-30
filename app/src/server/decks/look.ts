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

/** Returns the slide with what its picture really shows, marked as looked. Its words are never changed here. */
export async function lookAtSlide(familyId: string, deckId: string, title: string, slide: LessonSlide): Promise<LessonSlide> {
  const path = slide.visual?.path;
  if (!path || !["ai", "photo", "diagram"].includes(slide.visual?.kind ?? "")) return { ...slide, looked: true };
  try {
    const route = await lookRoute(familyId);
    const image = await loadDeckImage(path);
    const answer = await callVisionStructured(DECK_LOOK_ROLE, {
      system: deckPromptSection("look"),
      prompt: JSON.stringify({ lesson: title, heading: slide.heading, takeaway: slide.takeaway, caption: slide.caption, narration: slide.narration }),
      schema: lookSchema,
      documents: [{ mediaType: "image/jpeg", data: image.toString("base64") }],
    }, { familyId, ref: { table: "jobs", id: deckId } }, { ...defaultRouterDeps, loadRoute: async () => route });
    const { seen, matches, problem } = lookSchema.parse(answer.result);
    return { ...slide, looked: true, seen: seen.trim().slice(0, 900) || undefined, doubt: matches ? undefined : problem.trim().slice(0, 400) || undefined };
  } catch (error) {
    console.error(`deck look skipped: ${(error as Error).message}`);
    return { ...slide, looked: true };
  }
}
