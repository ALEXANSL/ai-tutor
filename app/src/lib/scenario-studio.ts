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
export const SCENARIO_MAX_EPISODES = 40;
/** Episodes added in one «Додати серії» request. */
export const SCENARIO_MAX_EXTEND = 10;
/** Earlier series (seasons) one series can continue. */
export const SCENARIO_MAX_PREVIOUS = 5;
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
  /** «Однаковий стиль усіх серій»: shared characters, look, narrator, tone and episode structure (absent on old series: on for cartoons). */
  consistent: z.boolean().optional(),
  /** Alex 2026-12-08: this series continues earlier ones (seasons): their characters, style and story carry over. */
  continues: z.array(z.string().uuid()).max(SCENARIO_MAX_PREVIOUS).optional(),
}).strict();
export const scenarioExtendSchema = z.object({
  episodes: z.array(z.object({ title: z.string().trim().min(1).max(180), logline: z.string().trim().min(1).max(700) })).min(1).max(SCENARIO_MAX_EXTEND),
});
export type ScenarioRequest = z.infer<typeof scenarioRequestSchema>;

/** Model answer for the plan of a series (strict structured output: no optional fields). */
export const scenarioOutlineSchema = z.object({
  look: z.string().trim().min(1).max(1500),
  style: z.string().trim().min(1).max(1500),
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
  /** Series bible in words: narrator, tone, rhythm and the recurring structure of an episode (plans made after 2026-12-08). */
  style?: string | null;
  episodes: ScenarioEpisode[];
  spentUsd: number;
  /** Work running in the background (Alex 2026-12-08: the page may be closed). */
  work?: ScenarioWork;
}

export interface ScenarioWork {
  plan: boolean;
  /** «Додати серії»: new episodes after the existing ones (and, if asked, their scripts right away). */
  extend?: { count: number; wish: string; write: boolean };
  /** Episode indexes still to write, in order. */
  pending: number[];
  total: number;
  done: number;
  failed: { index: number; reason: string }[];
  startedAt: string;
  /** Last sign of life of the background worker; a stale beat means it stopped and must be resumed. */
  beatAt: string;
}

/** Scripts written at the same time in the background. */
export const SCENARIO_PARALLEL = 5;
const PLAN_SECONDS = 40;
const ROUND_SECONDS = 50;
export const SCENARIO_STALE_MS = 6 * 60_000;

export function isConsistent(request: Pick<ScenarioRequest, "kind" | "consistent">) {
  return request.consistent ?? request.kind === "cartoon";
}

export function scenarioWorkActive(work: ScenarioWork | undefined): boolean {
  return !!work && (work.plan || !!work.extend || work.pending.length > 0);
}

/** A cautious estimate of the time left, shown to the parent (seconds). */
export function scenarioWorkSecondsLeft(work: ScenarioWork) {
  const extra = work.extend?.write ? work.extend.count : 0;
  return (work.plan || work.extend ? PLAN_SECONDS : 0) + Math.ceil((work.pending.length + extra) / SCENARIO_PARALLEL) * ROUND_SECONDS;
}

export function formatWait(seconds: number) {
  if (seconds <= 60) return "близько хвилини";
  return `близько ${Math.ceil(seconds / 60)} хв`;
}

/** Cost shown before a bulk launch. */
export function bulkEstimateUsd(count: number) {
  return Math.round(count * SCENARIO_EPISODE_ESTIMATE_USD * 100) / 100;
}

/** A short piece of an already written episode, so the next ones keep its manner. */
export function styleSample(series: Pick<ScenarioSeries, "episodes">, skip: number[] = []): string | null {
  const written = series.episodes.find((e, i) => e.script && !skip.includes(i));
  if (!written?.script) return null;
  const text = written.script.scenes.slice(0, 3).map(s => s.narration).join("\n");
  return text.length > 700 ? `${text.slice(0, 700)}…` : text;
}

/** Ready-to-paste text for Pictory's "Script to video". */
export function pictoryScript(series: Pick<ScenarioSeries, "request" | "look">, episode: ScenarioEpisode, index: number): string {
  const same = isConsistent(series.request);
  const look = same ? series.look : null;
  const scenes = (episode.script?.scenes ?? []).map((scene, i) => [
    `СЦЕНА ${i + 1}: ${scene.title}`,
    "ТЕКСТ ОЗВУЧЕННЯ — читати дослівно:", scene.narration,
    "ВІЗУАЛІЗАЦІЯ — інструкція, не озвучувати:", [look ? `Series look: ${look}` : "", scene.visualPrompt, NO_VISUAL_TEXT].filter(Boolean).join("\n"),
  ].join("\n")).join("\n\n");
  return [
    `${series.request.title} — серія ${index + 1}: ${episode.title}`,
    "Українська озвучка. Збережи порядок сцен і точний текст диктора. Не додавай реплік, вступів чи висновків. Озвучуй лише поля «ТЕКСТ ОЗВУЧЕННЯ».",
    series.request.kind === "cartoon"
      ? `Стиль: анімований мультфільм${same ? ", однакові персонажі й манера малювання в усіх сценах і серіях" : ""}.`
      : `Стиль: пізнавальне відео, реалістичні кадри за змістом кожної сцени${same ? ", однакова подача в усіх серіях" : ""}.`,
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

/** What a continuing series needs to know about an earlier one (kept short for the prompt). */
export function seasonDigest(series: Pick<ScenarioSeries, "request" | "look" | "style" | "episodes">) {
  return {
    title: series.request.title, idea: series.request.idea.slice(0, 800), notes: series.request.notes?.slice(0, 800) || null,
    look: series.look, style: series.style ?? null,
    episodes: series.episodes.slice(0, SCENARIO_MAX_EPISODES).map((e, i) => `${i + 1}. ${e.title} — ${e.logline}`),
  };
}
