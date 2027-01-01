import "server-only";
import { z } from "zod";
import { PDFDocument } from "pdf-lib";
import { callStructured, callVisionStructured, defaultRouterDeps } from "@/server/ai/router";
import { AiNotConfiguredError, type ModelRoute } from "@/server/ai/types";
import { createServiceClient } from "@/server/supabase/clients";
import { forFamily } from "@/server/db/family-scope";
import type { LessonSlide, LessonSlidePlan } from "@/lib/lesson-slide-plan";
import type { SlideCheckIssue } from "@/lib/narrated-deck";
import { slideOnScreen } from "@/lib/slide-screen";
import { deckPromptSection, outOfFunds } from "./team";

/**
 * D-246 (Alex 2026-12-20, idea from the pptx skill's Visual QA): a vision model looks at the
 * finished slides, as the child will see them, before the voice is recorded. It flags text cut off
 * or spilling out of its box, overlapping elements, unreadable contrast and words broken across
 * lines. Overflowing or broken text gets one automatic fix (shorter on-screen text, same voice);
 * whatever remains is kept on the deck for the record. Never a hard stop (studio-autonomy).
 * D-266 (audit of 2026-12-31): until then nobody ever looked at a finished slide with its meaning in mind:
 * the reviewer reads a description, and this check was told to ignore the content. A number line with
 * «−3» in a wrong place, or a photo of something else, passed every stage. "content" issues now go back
 * to the release gate once more before the voice is recorded.
 */
export const SLIDE_CHECK_ROLE = "deck.slide_check";
export const SLIDE_CHECK_PAGES = 8;
/** D-266: the check also judges WHAT is on the finished slide (a drawing against the voice), so the
 * light model is not enough. Rows seeded with it earlier are read as this model. */
const MODEL = "gpt-5.4", OLD_MODEL = "gpt-5.4-mini";

export const slideCheckSchema = z.object({
  issues: z.array(z.object({
    slide: z.number().int(),
    kind: z.enum(["overflow", "overlap", "contrast", "broken_word", "other", "content"]),
    problem: z.string(),
    fix: z.string(),
  })),
});

/** Overflow and broken words are fixed by shorter text; contrast and overlap need the designer. */
export const FIXABLE_KINDS: ReadonlySet<SlideCheckIssue["kind"]> = new Set(["overflow", "broken_word", "overlap"]);

async function checkRoute(familyId: string): Promise<ModelRoute> {
  const db = createServiceClient();
  const price = await db.from("model_prices").upsert({ provider: "openai", model: MODEL, input_usd_per_mtok: 2.5, output_usd_per_mtok: 15, cache_read_usd_per_mtok: 0.25, notes: "GPT-5.4 list prices; finished-slide check (D-246, D-266)." }, { onConflict: "provider,model", ignoreDuplicates: true });
  const seeded = await db.from("model_routes").upsert({
    family_id: familyId, role: SLIDE_CHECK_ROLE, primary_provider: "openai", primary_model: MODEL,
    fallback_provider: "anthropic", fallback_model: "claude-sonnet-5",
    params: { max_tokens: 4000, effort: "low", timeout_ms: 170_000, budget_policy: "primary" },
  }, { onConflict: "family_id,role", ignoreDuplicates: true });
  if (price.error || seeded.error) throw new AiNotConfiguredError("deck_slide_check_route");
  const { data, error } = await forFamily(familyId).select("model_routes", "*").eq("role", SLIDE_CHECK_ROLE).maybeSingle<ModelRoute>();
  if (error || !data) throw new AiNotConfiguredError("deck_slide_check_route_read");
  return data.primary_model === OLD_MODEL ? { ...data, primary_model: MODEL, params: { ...data.params, timeout_ms: Math.max(Number(data.params?.timeout_ms) || 0, 170_000) } } : data;
}

/** What the slide is meant to say on screen, so the model can tell a cut word from a short one. */
function screenText(slide: LessonSlide | undefined) {
  if (!slide) return {};
  return {
    heading: slide.heading, takeaway: slide.takeaway, caption: slide.caption,
    ...(slide.diagram?.items.length ? { diagram: slide.diagram.items } : {}),
  };
}

/** What the voice says and what the drawing must show: only the check that looks at the pages needs it. */
function meaning(slide: LessonSlide) {
  const { board, drawing, example, mapPlaces, options } = slideOnScreen(slide) as { options?: unknown; board?: unknown; drawing?: { figures?: unknown; labels?: { text: string }[] }; example?: unknown; mapPlaces?: unknown };
  return {
    narration: slide.narration,
    ...(board ? { board } : {}), ...(options ? { options } : {}), ...(example ? { example } : {}), ...(mapPlaces ? { mapPlaces } : {}),
    // The pixels of a hand-made drawing are on the page itself; its words are enough here.
    ...(drawing ? { drawing: drawing.figures ? { figures: drawing.figures } : { labels: drawing.labels?.map(label => label.text) } } : {}),
    ...(slide.cover || slide.outro ? { madeByApp: true } : {}), ...(slide.pictureOff ? { pictureRemoved: true } : {}),
  };
}

/** Keeps only issues about the pages that were sent, numbered as slides of the whole deck. */
export function acceptIssues(answer: z.infer<typeof slideCheckSchema>, from: number, count: number): SlideCheckIssue[] {
  return answer.issues
    .filter(issue => issue.slide >= from + 1 && issue.slide <= from + count && issue.problem.trim())
    .map(issue => ({ slide: issue.slide, kind: issue.kind, problem: issue.problem.trim().slice(0, 300), fix: issue.fix.trim().slice(0, 300) }));
}

/** Checks slides from+1 … from+count of the rendered PDF; on a failure returns no issues. Without funds
 * the lesson waits instead: the last look at the finished slides is not skipped silently. */
export async function checkSlidePages(familyId: string, deckId: string, pdf: Uint8Array, from: number, plan: LessonSlidePlan, most = SLIDE_CHECK_PAGES): Promise<{ issues: SlideCheckIssue[]; pages: number }> {
  const source = await PDFDocument.load(pdf);
  const pages = source.getPageCount();
  const count = Math.max(0, Math.min(most, SLIDE_CHECK_PAGES, pages - from));
  if (!count) return { issues: [], pages };
  try {
    const part = await PDFDocument.create();
    const copied = await part.copyPages(source, Array.from({ length: count }, (_, i) => from + i));
    copied.forEach(page => part.addPage(page));
    const route = await checkRoute(familyId);
    const answer = await callVisionStructured(SLIDE_CHECK_ROLE, {
      system: deckPromptSection("slide_check"),
      prompt: JSON.stringify({ firstSlide: from + 1, slides: plan.slides.slice(from, from + count).map((slide, i) => ({ slide: from + i + 1, ...screenText(slide), ...meaning(slide) })) }),
      schema: slideCheckSchema,
      documents: [{ mediaType: "application/pdf", data: Buffer.from(await part.save()).toString("base64") }],
    }, { familyId, ref: { table: "jobs", id: deckId } }, { ...defaultRouterDeps, loadRoute: async () => route });
    return { issues: acceptIssues(slideCheckSchema.parse(answer.result), from, count), pages };
  } catch (error) {
    if (outOfFunds(error)) throw error;
    console.error(`deck slide check skipped: ${(error as Error).message}`);
    return { issues: [], pages };
  }
}

export const slideFitSchema = z.object({
  slides: z.array(z.object({ slide: z.number().int(), heading: z.string(), takeaway: z.string(), caption: z.string(), diagram: z.array(z.object({ title: z.string(), note: z.string() })) })),
});

/** A shortened text is taken only when it is not empty and not longer than the original. */
function shorter(original: string, proposed: string) {
  const text = proposed.trim();
  return text && text.length <= original.length ? text : original;
}

/** Applies the model's shorter on-screen texts; the voice, pictures and examples never change. */
export function acceptFit(plan: LessonSlidePlan, answer: z.infer<typeof slideFitSchema>): LessonSlidePlan {
  const slides = [...plan.slides];
  for (const fit of answer.slides) {
    const slide = slides[fit.slide - 1];
    if (!slide) continue;
    const items = slide.diagram?.items;
    const diagram = slide.diagram && items && fit.diagram.length === items.length
      ? { ...slide.diagram, items: items.map((item, i) => ({ title: shorter(item.title, fit.diagram[i]!.title), note: shorter(item.note, fit.diagram[i]!.note) })) }
      : slide.diagram;
    slides[fit.slide - 1] = {
      ...slide,
      heading: shorter(slide.heading, fit.heading),
      takeaway: shorter(slide.takeaway, fit.takeaway),
      caption: shorter(slide.caption, fit.caption),
      ...(diagram ? { diagram } : {}),
    };
  }
  return { ...plan, slides };
}

/** One automatic fix: shorter on-screen text for the slides where it did not fit. Same plan on failure. */
export async function fitSlideTexts(familyId: string, deckId: string, plan: LessonSlidePlan, issues: SlideCheckIssue[]): Promise<LessonSlidePlan> {
  const flagged = [...new Set(issues.filter(issue => FIXABLE_KINDS.has(issue.kind)).map(issue => issue.slide))].filter(n => plan.slides[n - 1]);
  if (!flagged.length) return plan;
  try {
    const route = await checkRoute(familyId);
    const answer = await callStructured(SLIDE_CHECK_ROLE, {
      system: deckPromptSection("slide_fit"),
      prompt: JSON.stringify({
        // The voice is not changed: it is sent read-only, so words it refers to stay on screen.
        slides: flagged.map(n => ({ slide: n, ...screenText(plan.slides[n - 1]), diagram: plan.slides[n - 1]!.diagram?.items ?? [], narration: plan.slides[n - 1]!.narration })),
        issues: issues.filter(issue => flagged.includes(issue.slide)),
      }),
      schema: slideFitSchema,
    }, { familyId, ref: { table: "jobs", id: deckId } }, { ...defaultRouterDeps, loadRoute: async () => route });
    return acceptFit(plan, slideFitSchema.parse(answer.result));
  } catch (error) {
    console.error(`deck slide fit skipped: ${(error as Error).message}`);
    return plan;
  }
}
