import { z } from "zod";
import { NO_VISUAL_TEXT } from "./video-script";

/**
 * D-169 «Майстерня сценаріїв»: series of educational videos or cartoons whose scripts the parent
 * pastes into Pictory by hand (Pictory has no API). One series = one `jobs` row (type SCENARIO_SERIES).
 */
export const SCENARIO_KINDS = { explainer: "Пізнавальні відео", cartoon: "Мультфільм" } as const;
/** Alex 2026-12-08: the format and the viewer's age are explicit choices; documentary for teens is the default for educational series. */
export const SCENARIO_FORMATS = {
  documentary: { title: "Документальне відео", hint: "Реальні кадри й фото місць, пам’яток, артефактів і подій. Дикторський текст як у науково-популярному фільмі. Без вигаданих персонажів." },
  realistic: { title: "Реалістичне навчальне відео", hint: "Реалістичні кадри плюс історичні реконструкції й художні сцени якості художнього фільму. Пояснення для навчання." },
  cartoon: { title: "Мультфільм", hint: "Мальовані персонажі й історія, наприклад за книгою." },
} as const;
export type ScenarioFormat = keyof typeof SCENARIO_FORMATS;
export const SCENARIO_AGES = { "6-9": "Діти 6–9 років", "10-14": "Підлітки 10–14 років", "15-18": "Старшокласники 15–18 років", adult: "Дорослі" } as const;
export type ScenarioAge = keyof typeof SCENARIO_AGES;
export const SCENARIO_AUDIENCES = { kids: "Діти", adults: "Дорослі" } as const;
export type ScenarioKind = keyof typeof SCENARIO_KINDS;
export type ScenarioAudience = keyof typeof SCENARIO_AUDIENCES;
export const SCENARIO_MAX_EPISODES = 40;
/** Episodes added in one «Додати серії» request. */
export const SCENARIO_MAX_EXTEND = 10;
/** Earlier series (seasons) one series can continue. */
export const SCENARIO_MAX_PREVIOUS = 5;
/** Shown on the buttons before anything is spent (GPT-4.1 mini list price, a whole script ≈ 3–6k tokens). */
/** GPT-5.4 writer + check (+ a rewrite when the check fails), list prices 2026-12-08. */
export const SCENARIO_OUTLINE_ESTIMATE_USD = 0.03;
export const SCENARIO_EPISODE_ESTIMATE_USD = 0.1;
/** D-184 (Alex 2026-12-11): the review loop rewrites a script automatically, but never more than 3 times. */
export const SCENARIO_MAX_REWRITES = 3;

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
  format: z.enum(["documentary", "realistic", "cartoon"]).optional(),
  /** Upper end of the length («5–7 хв»); absent = exactly `minutes`. */
  minutesMax: z.number().int().min(1).max(15).optional(),
  age: z.enum(["6-9", "10-14", "15-18", "adult"]).optional(),
}).strict();

/** Series saved before 2026-12-08 have no format: an explainer becomes documentary. */
export function formatOf(r: Pick<ScenarioRequest, "kind" | "format">): ScenarioFormat {
  return r.format ?? (r.kind === "cartoon" ? "cartoon" : "documentary");
}
/** Series saved before 2026-12-08 have no age: «Діти» meant the 10–14 teens the channel is for. */
export function ageOf(r: Pick<ScenarioRequest, "audience" | "age">): ScenarioAge {
  return r.age ?? (r.audience === "adults" ? "adult" : "10-14");
}
/** Spoken words in a script and the words its length needs (~130 words a minute). */
export function narrationWords(scenes: { narration: string }[]) {
  return scenes.reduce((n, s) => n + s.narration.split(/\s+/).filter(Boolean).length, 0);
}
export const WORDS_PER_MINUTE = 130;
/** Alex 2026-12-08: «5–7 хвилин» means 5–7 minutes. Words the narration needs: aim at the middle, never below the lower end. */
export function lengthTarget(r: Pick<ScenarioRequest, "minutes" | "minutesMax">) {
  const max = Math.max(r.minutes, r.minutesMax ?? r.minutes);
  return { min: Math.round(r.minutes * WORDS_PER_MINUTE * 0.95), aim: Math.round(((r.minutes + max) / 2) * WORDS_PER_MINUTE), max: Math.round(max * WORDS_PER_MINUTE * 1.1), label: max > r.minutes ? `${r.minutes}–${max} хв` : `${r.minutes} хв` };
}
/** Writers undershoot a total word count; a fixed number of scenes with a per-scene budget (aim + 10 %) lands near the target. */
export function sceneBudget(aim: number) {
  const words = Math.round(aim * 1.1);
  const scenes = Math.min(30, Math.max(2, Math.round(words / 65)));
  return { words, scenes, perScene: Math.round(words / scenes) };
}
export function minutesOf(scenes: { narration: string }[]) {
  return narrationWords(scenes) / WORDS_PER_MINUTE;
}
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
    narration: z.string().trim().min(1).max(2400),
    visualPrompt: z.string().trim().min(1).max(1800),
  })).min(2).max(30),
});
/** Alex 2026-12-08: before planning, the AI analyses the request — verified facts, what is doubtful, must / nice / later. Editable. */
const briefList = z.array(z.string().trim().min(1).max(500)).max(30);
export const scenarioBriefSchema = z.object({
  summary: z.string().trim().min(1).max(1500),
  facts: briefList, doubtful: briefList, must: briefList, nice: briefList, later: briefList,
});
export type ScenarioBrief = z.infer<typeof scenarioBriefSchema> & { at: string; edited?: boolean; web?: boolean };
export const SCENARIO_BRIEF_ESTIMATE_USD = 0.04;
export const BRIEF_SECTIONS = [
  ["facts", "Перевірені факти й джерела", "Що ШІ знає напевно: факти, дати, де записано чи знайдено."],
  ["doubtful", "Сумнівне — не використовувати", "Вигадки, спірні твердження, чужий фольклор, анахронізми."],
  ["must", "Обов’язково", "Без чого серія не вдасться."],
  ["nice", "Бажано", "Що зробить серію кращою, якщо вміститься."],
  ["later", "Відкласти або відхилити", "Що краще зробити окремо, пізніше чи не робити зовсім."],
] as const;

/** The independent check of a script against the author's wishes, format and age. */
export const scenarioCheckSchema = z.object({ ok: z.boolean(), problems: z.array(z.string().trim().min(1).max(400)).max(8) });
/** D-185: the reviewer sorts what it finds; only `critical` sends a script back for a rewrite. */
export const scenarioReviewSchema = z.object({
  critical: z.array(z.string().trim().min(1).max(400)).max(6),
  minor: z.array(z.string().trim().min(1).max(400)).max(6),
});
/** Version of the reviewer; drafts checked by an older one are reviewed again before any rewrite. */
export const SCENARIO_REVIEWER = 2;
export type ScenarioScene = z.infer<typeof scenarioScenesSchema>["scenes"][number];

export interface ScenarioEpisode {
  title: string; logline: string;
  /** The parent's remark for this episode, used when its script is written. */
  note?: string;
  script?: { scenes: ScenarioScene[]; model: string; at: string;
    /** Result of the check against the author's wishes (scripts written after 2026-12-08). */
    check?: { ok: boolean; problems: string[] };
    /** D-184: rewrites after the review so far (at most SCENARIO_MAX_REWRITES). */
    rewrites?: number;
    /** D-184: the write → review → rewrite loop is not finished yet; the background worker continues it. */
    reviewing?: boolean;
    /** D-185: reviewer version that produced `check`. */
    reviewer?: number;
    /** D-185: the reviewer's non-blocking tips (shown, never cause a rewrite). */
    tips?: string[] };
  /** The finished Pictory video (a link the parent pastes), which marks the episode done. */
  videoUrl?: string;
  /** D-171b: the keeper puts a pasted Pictory video on YouTube itself; then `videoUrl` becomes the YouTube link. */
  /** Alex 2026-12-09: the finished MP4 uploaded from the parent's computer (Pictory gives no direct file link).
   * Private storage; removed after it is on YouTube. Takes priority over a pasted link. */
  file?: { path: string; name?: string; size?: number; at: string };
  youtube?: { videoId?: string; source?: string; error?: string; busyAt?: string; at: string;
    /** Length of the uploaded file (seconds), measured before upload. */
    seconds?: number;
    /** The parent pressed «Викласти на YouTube» for this link (nothing is uploaded without it). */
    approved?: boolean };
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
  /** Analysis of the request made before the plan; the parent can edit it. */
  brief?: ScenarioBrief;
}

export interface ScenarioWork {
  plan: boolean;
  /** Analyse the request (facts, must / nice / later) before planning. */
  analyze?: boolean;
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
const PLAN_SECONDS = 60;
const ROUND_SECONDS = 150;
export const SCENARIO_STALE_MS = 6 * 60_000;

export function isConsistent(request: Pick<ScenarioRequest, "kind" | "consistent">) {
  return request.consistent ?? request.kind === "cartoon";
}

export function scenarioWorkActive(work: ScenarioWork | undefined): boolean {
  return !!work && (work.plan || !!work.analyze || !!work.extend || work.pending.length > 0);
}

/** A cautious estimate of the time left, shown to the parent (seconds). */
export function scenarioWorkSecondsLeft(work: ScenarioWork) {
  const extra = work.extend?.write ? work.extend.count : 0;
  return (work.analyze ? PLAN_SECONDS : 0) + (work.plan || work.extend ? PLAN_SECONDS : 0) + Math.ceil((work.pending.length + extra) / SCENARIO_PARALLEL) * ROUND_SECONDS;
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
  const format = formatOf(series.request);
  // Documentary: real footage only, so a drawn «look» (characters, art style) must never reach the visuals.
  const look = same && format !== "documentary" ? series.look : null;
  const scenes = (episode.script?.scenes ?? []).map((scene, i) => [
    `СЦЕНА ${i + 1}: ${scene.title}`,
    "ТЕКСТ ОЗВУЧЕННЯ — читати дослівно:", scene.narration,
    "ВІЗУАЛІЗАЦІЯ — інструкція, не озвучувати:", [look ? `Series look: ${look}` : "", scene.visualPrompt, NO_VISUAL_TEXT].filter(Boolean).join("\n"),
  ].join("\n")).join("\n\n");
  return [
    `${series.request.title} — серія ${index + 1}: ${episode.title}`,
    "Українська озвучка. Збережи порядок сцен і точний текст диктора. Не додавай реплік, вступів чи висновків. Озвучуй лише поля «ТЕКСТ ОЗВУЧЕННЯ».",
    format === "cartoon"
      ? `Стиль: анімований мультфільм${same ? ", однакові персонажі й манера малювання в усіх сценах і серіях" : ""}.`
      : format === "documentary"
        ? "Стиль: документальний фільм. Для кожної сцени бери РЕАЛЬНІ стокові відео або фото саме того місця, пам’ятки, артефакту, картини чи події, що названі у візуалізації. Жодних ілюстрацій, мультяшної графіки, аватарів чи вигаданих ведучих."
        : "Стиль: реалістичне навчальне відео якості художнього фільму: реальні кадри місць і пам’яток, де потрібно — реалістичні історичні реконструкції. Жодної мультяшної графіки.",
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
    return url.protocol === "https:" && text.length <= 2000 ? url.toString() : null;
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
