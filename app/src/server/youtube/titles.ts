import "server-only";
import { z } from "zod";
import { callStructured, defaultRouterDeps } from "@/server/ai/router";
import { seededRoute } from "@/server/decks/team";
import { cleanWrittenTitle } from "@/lib/youtube-metadata";
import { DESCRIPTION_ROLE, lessonOutline } from "./describe";
import type { NarratedDeck } from "@/lib/narrated-deck";

const ROUTE = {
  primary: { provider: "openai" as const, model: "gpt-5.4" },
  fallback: { provider: "anthropic" as const, model: "claude-opus-5-5" },
  maxTokens: 1500,
};
const schema = z.object({ first: z.string(), second: z.string() });

/**
 * Alex 2026-12-08: «дублікати перевір, там скоріше всього вони різні, можливо просто потрібно
 * поправити назви». Two different lessons with almost the same title get titles that say what
 * each one is about (~$0.01 a pair). Nothing is hidden here.
 */
export async function distinctTitles(family: string, a: { title: string; deck?: NarratedDeck }, b: { title: string; deck?: NarratedDeck }) {
  const route = await seededRoute(family, DESCRIPTION_ROLE, ROUTE, 60_000);
  const outline = (deck?: NarratedDeck) => lessonOutline(deck).slice(0, 30).map(s => ({ heading: s.heading, takeaway: s.takeaway }));
  const answer = await callStructured(DESCRIPTION_ROLE, {
    system: [
      "Ти редактор назв відеоуроків на безкоштовному українському YouTube-каналі для школярів.",
      "Дано два РІЗНІ уроки з майже однаковими назвами. Напиши для кожного нову назву українською (до 70 символів), щоб з неї було видно, чим саме цей урок відрізняється від іншого: на чому він зосереджений (наприклад, читання твору чи аналіз образів; пояснення теорії чи розв'язування задач).",
      "Назва — справжня тема уроку пошуковими словами, без «Урок N», номерів параграфів, дат, назви предмета й класу, без емодзі й лапок-ялинок довкола всієї назви. Нічого не вигадуй, бери лише те, що є в уроці.",
    ].join("\n"),
    prompt: JSON.stringify({ first: { title: a.title, slides: outline(a.deck) }, second: { title: b.title, slides: outline(b.deck) } }).slice(0, 40000),
    schema, work: "title-pair",
  }, { familyId: family }, { ...defaultRouterDeps, loadRoute: async () => route });
  const result = schema.parse(answer.result);
  return { first: cleanWrittenTitle(result.first), second: cleanWrittenTitle(result.second) };
}
