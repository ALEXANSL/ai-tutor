import { z } from "zod";
import { NO_VISUAL_TEXT } from "./video-script";

/**
 * D-169 «Майстерня сценаріїв»: series of educational videos or cartoons whose scripts the parent
 * pastes into Pictory by hand (Pictory has no API). One series = one `jobs` row (type SCENARIO_SERIES).
 */
export const SCENARIO_KINDS = { explainer: "Пізнавальні відео", cartoon: "Мультфільм" } as const;
export const SCENARIO_AUDIENCES = { kids: "Діти", adults: "Дорослі" } as const;
export type ScenarioKind = keyof typeof SCENARIO_KINDS;
export type ScenarioAudience = keyof typeof SCENARIO_AUDIENCES;
export const SCENARIO_MAX_EPISODES = 20;
/** Shown on the buttons before anything is spent (GPT-4.1 mini list price, a whole script ≈ 3–6k tokens). */
export const SCENARIO_OUTLINE_ESTIMATE_USD = 0.01;
export const SCENARIO_EPISODE_ESTIMATE_USD = 0.02;

export const scenarioRequestSchema = z.object({
  title: z.string().trim().min(1, "Назви серію.").max(200),
  idea: z.string().trim().min(1, "Опиши, про що серія.").max(4000),
  kind: z.enum(["explainer", "cartoon"]),
  audience: z.enum(["kids", "adults"]),
  episodes: z.number().int().min(1).max(SCENARIO_MAX_EPISODES),
  minutes: z.number().int().min(1).max(12),
  sourceText: z.string().trim().max(40000),
  /** The parent's wishes and remarks; the AI must follow them (absent on series saved before 2026-12-08). */
  notes: z.string().trim().max(4000).optional(),
}).strict();
export type ScenarioRequest = z.infer<typeof scenarioRequestSchema>;

/** Model answer for the plan of a series (strict structured output: no optional fields). */
export const scenarioOutlineSchema = z.object({
  look: z.string().trim().min(1).max(1500),
  episodes: z.array(z.object({ title: z.string().trim().min(1).max(180), logline: z.string().trim().min(1).max(700) })).min(1).max(SCENARIO_MAX_EPISODES),
});
export const scenarioScenesSchema = z.object({
  scenes: z.array(z.object({
    title: z.string().trim().min(1).max(180),
    narration: z.string().trim().min(1).max(1800),
    visualPrompt: z.string().trim().min(1).max(1800),
  })).min(2).max(24),
});
export type ScenarioScene = z.infer<typeof scenarioScenesSchema>["scenes"][number];

export interface ScenarioEpisode {
  title: string; logline: string;
  /** The parent's remark for this episode, used when its script is written. */
  note?: string;
  script?: { scenes: ScenarioScene[]; model: string; at: string };
  /** The finished Pictory video (a link the parent pastes), which marks the episode done. */
  videoUrl?: string;
}
export interface ScenarioSeries {
  version: 1; revision: number; createdAt: string; request: ScenarioRequest;
  /** Visual bible: characters, setting and art style repeated in every scene prompt so episodes look alike. */
  look: string | null;
  episodes: ScenarioEpisode[];
  spentUsd: number;
}

/** Ready-to-paste text for Pictory's "Script to video". */
export function pictoryScript(series: Pick<ScenarioSeries, "request" | "look">, episode: ScenarioEpisode, index: number): string {
  const scenes = (episode.script?.scenes ?? []).map((scene, i) => [
    `СЦЕНА ${i + 1}: ${scene.title}`,
    "ТЕКСТ ОЗВУЧЕННЯ — читати дослівно:", scene.narration,
    "ВІЗУАЛІЗАЦІЯ — інструкція, не озвучувати:", [series.look ? `Series look: ${series.look}` : "", scene.visualPrompt, NO_VISUAL_TEXT].filter(Boolean).join("\n"),
  ].join("\n")).join("\n\n");
  return [
    `${series.request.title} — серія ${index + 1}: ${episode.title}`,
    "Українська озвучка. Збережи порядок сцен і точний текст диктора. Не додавай реплік, вступів чи висновків. Озвучуй лише поля «ТЕКСТ ОЗВУЧЕННЯ».",
    series.request.kind === "cartoon" ? "Стиль: анімований мультфільм, однакові персонажі в усіх сценах і серіях." : "Стиль: пізнавальне відео, реалістичні кадри за змістом кожної сцени.",
    "Вимкни автоматичні субтитри, текстові накладки та титри. Жодного тексту у візуалізаціях.",
    scenes,
  ].join("\n\n");
}

export function narrationOnly(episode: ScenarioEpisode) {
  return (episode.script?.scenes ?? []).map(scene => scene.narration).join("\n\n");
}

/** Only links the parent can open; Pictory share links, YouTube, Drive and the like. */
export function cleanVideoUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && text.length <= 500 ? url.toString() : null;
  } catch { return null; }
}
