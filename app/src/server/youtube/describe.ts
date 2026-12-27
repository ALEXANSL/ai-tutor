import "server-only";
import { z } from "zod";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { deckPromptSection, seededRoute } from "@/server/decks/team";
import { ownerRules } from "@/server/quality/rules";
import { cleanWrittenTitle, richDescription, type WrittenDescription } from "@/lib/youtube-metadata";
import type { NarratedDeck } from "@/lib/narrated-deck";

/**
 * D-151 (Alex 2026-12-03 "add descriptions to the uploaded lessons"): a rich, searchable
 * description written from what the lesson actually says (plan and narration of the deck),
 * plus a public title that names the real topic; about $0.01–0.02 per video. Used for new uploads and for the parent's hand-uploaded videos.
 */
export const DESCRIPTION_ROLE = "youtube.description";
const ROUTE = {
  primary: { provider: "openai" as const, model: "gpt-5.4" },
  fallback: { provider: "anthropic" as const, model: "claude-opus-5-5" },
  maxTokens: 4000,
};
const schema = z.object({
  title: z.string(),
  hook: z.string(),
  learn: z.array(z.string()),
  terms: z.array(z.object({ term: z.string(), meaning: z.string() })),
  forAdults: z.string(),
  hashtags: z.array(z.string()),
  tags: z.array(z.string()),
});

/** The lesson's own words: plan headings and key ideas when the deck was generated, else the narration. */
export function lessonOutline(deck: NarratedDeck | undefined) {
  if (!deck) return [];
  const plan = deck.generated?.plan?.slides ?? [];
  return deck.slides.map((s, i) => ({ heading: plan[i]?.heading ?? "", takeaway: plan[i]?.takeaway ?? "", narration: s.narration.slice(0, 1200) }))
    .filter(s => s.heading || s.takeaway || s.narration);
}

export async function writeVideoDescription(family: string, lesson: { title: string; subject: string | null; grade: number | null; deck?: NarratedDeck; ref?: string }) {
  const route = await seededRoute(family, DESCRIPTION_ROLE, ROUTE, 90_000);
  const slides = lessonOutline(lesson.deck);
  const answer = await callStructured(DESCRIPTION_ROLE, {
    // D-175: Alex's stored rules for YouTube texts (no «Урок N», no НУШ claim, real topic, search words).
    system: `${deckPromptSection("youtube_description")}\n\n${await ownerRules(family, ["youtube"])}`,
    prompt: JSON.stringify({ title: lesson.title, subject: lesson.subject, grade: lesson.grade, slides: slides.slice(0, 60) }).slice(0, 90000),
    schema, work: "video-description",
  }, { familyId: family, ...(lesson.ref ? { ref: { table: "jobs", id: lesson.ref } } : {}) }, { ...defaultRouterDeps, loadRoute: async () => ({ ...route, params: { ...route.params, service_tier: "flex" } }) });
  const written: WrittenDescription = schema.parse(answer.result);
  const tags = [...new Set(written.tags.map(t => t.replace(/[<>,]/g, "").trim()).filter(t => t && t.length <= 60))];
  // The public title names the real topic (Alex 2026-12-04), not "Урок 19" or "діагностична №4".
  const title = cleanWrittenTitle(written.title) || lesson.title;
  return { title, description: richDescription({ ...lesson, title }, written), tags };
}
