import "server-only";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { deckPromptSection, seededRoute } from "@/server/decks/team";
import { lessonSlideSource } from "@/server/decks/lesson-content";
import { lessonQualitySchema, type LessonQuality } from "@/lib/youtube-quality";
import type { NarratedDeck } from "@/lib/narrated-deck";
import { briefForAuthor } from "@/lib/quality";
import { ownerRules } from "@/server/quality/rules";

/**
 * D-150: the independent check of a finished lesson before it goes to the public channel.
 * Another model than the lesson's author (Claude writes the lessons, GPT checks them here;
 * Claude is the reserve if GPT is down). One call per video, about $0.1–0.2.
 */
export const QUALITY_ROLE = "youtube.quality";
const ROUTE = {
  primary: { provider: "openai" as const, model: "gpt-5.4" },
  fallback: { provider: "anthropic" as const, model: "claude-opus-5-5" },
  maxTokens: 12000,
};

export async function checkLessonQuality(family: string, id: string, deck: NarratedDeck, context: { subject: string | null; grade: number | null }): Promise<{ quality: LessonQuality; model: string }> {
  const plan = deck.generated?.plan?.slides ?? [];
  const slides = deck.slides.map((s, i) => {
    const p = plan[i];
    return {
      slide: i + 1,
      narration: s.narration,
      ...(p ? {
        heading: p.heading, takeaway: p.takeaway, caption: p.caption, visualType: p.visualType ?? "", imagePrompt: p.imagePrompt ?? "",
        photoQuery: p.photoQuery, picture: p.visual?.kind ?? "none", credit: p.visual?.credit ?? "", ...(p.reading ? { reading: true } : {}),
      } : {}),
    };
  });
  const generated = deck.generated;
  const research = generated?.team?.research;
  const lesson = generated ? (generated.source ?? await lessonSlideSource(family, generated.href).catch(() => "")) : "";
  const route = await seededRoute(family, QUALITY_ROLE, ROUTE, 120_000);
  const answer = await callStructured(QUALITY_ROLE, {
    system: `${deckPromptSection("charter")}\n\n${deckPromptSection("youtube_quality")}\n\n${deckPromptSection("speech")}\n\n${await ownerRules(family, ["lesson", "youtube"])}`,
    prompt: JSON.stringify({
      title: deck.title, subject: context.subject, grade: context.grade, slides,
      factSheet: generated?.team?.factSheet ?? null, lesson: lesson.slice(0, 60000),
      // D-175: the online research behind the lesson (verified facts with sources, corrections).
      research: research && !("skipped" in research) ? briefForAuthor(research) : null,
    }),
    schema: lessonQualitySchema,
  }, { familyId: family, ref: { table: "jobs", id } }, { ...defaultRouterDeps, loadRoute: async () => ({ ...route, params: { ...route.params, service_tier: "flex" } }) });
  return { quality: lessonQualitySchema.parse(answer.result), model: `${answer.model.provider}/${answer.model.model}` };
}
