import { z } from "zod";
import { COURSE_DEFAULT_LESSONS, COURSE_LESSON_ESTIMATE_USD, courseStudioBudget } from "./course-studio";
import { SCENARIO_BRIEF_ESTIMATE_USD, SCENARIO_EPISODE_ESTIMATE_USD, SCENARIO_MAX_EPISODES, type ScenarioFormat, type ScenarioRequest } from "./scenario-studio";
import type { StudioRequest } from "./studio";

/**
 * JARVIS: what the parent wants to do, in his own words or by a tap. Free rules, no AI call: they only fill the form
 * in, the parent sees it and changes it before anything is created.
 */
export const TASK_KINDS = ["lesson", "course", "adult", "series"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export type Intent = "talk" | "lesson" | "course" | "series" | "youtube" | "dev";
export const STUDIO_OF: Record<TaskKind, { name: string; made: string }> = {
  lesson: { name: "Майстерня ШІ", made: "Урок" },
  course: { name: "Майстерня курсів", made: "Курс для дитини" },
  adult: { name: "Майстерня курсів", made: "Курс для дорослих" },
  series: { name: "Майстерня сценаріїв", made: "Серія відео" },
};
export const MAX_TASK_TEXT = 4000;
const LESSON_ESTIMATE_USD = 4;

export const taskSchema = z.strictObject({
  /** Made on the device: repeating the same request never creates a second task. */
  id: z.uuid(),
  kind: z.enum(TASK_KINDS),
  title: z.string().trim().min(1, "Дай назву.").max(200),
  text: z.string().trim().min(3, "Опиши, що потрібно.").max(MAX_TASK_TEXT, `Опис задовгий: до ${MAX_TASK_TEXT} символів.`),
  count: z.int().min(1).max(60),
  subjectId: z.uuid().nullable(),
  format: z.enum(["documentary", "realistic", "cartoon"]),
  minutes: z.int().min(1).max(12),
}).superRefine((t, ctx) => {
  if ((t.kind === "course" || t.kind === "adult") && t.count < 2) ctx.addIssue({ code: "custom", path: ["count"], message: "У курсі має бути від 2 до 60 уроків." });
  if (t.kind === "series" && t.count > SCENARIO_MAX_EPISODES) ctx.addIssue({ code: "custom", path: ["count"], message: `У серії може бути до ${SCENARIO_MAX_EPISODES} відео.` });
});
export type Task = z.infer<typeof taskSchema>;

// `\b` does not know Cyrillic letters.
const word = (stems: string) => new RegExp(`(?<!\\p{L})(?:${stems})`, "iu");
const SERIES = word("мульт(?!имед)|серіал|відеосері|сценарі|(?:сері[яюїй]|серій)(?!\\p{L})");
const COURSE = word("курс(?!ов)");
const LESSON = word("урок|презентаці|навчи (?:доньку|дитину)|поясни (?:доньці|дитині)");
const ADULT = word("доросл|бізнес|підприєм|менеджер|продаж|маркетинг|слухач|ChatGPT|Claude|Gemini");
const TUBE = word("ютуб|youtube|шортс|shorts|плейлист|новини ші|випуск новин");
const MAKE = word("створ|зроб|підготу|зган|розроб|напиш|запиш|склад|потріб|хочу|давай|додай");
const TALK = word("обговор|порад|подумай|порівняй|чому|навіщо|чи варто|чи потрібн|як краще|що краще|проаналізуй|ідея|ідею");
/** The app itself, not something made with it. */
const APP = word("кнопк|екран|інтерфейс|застосун|додатк|сторінк|помилк|баг|кабінет|дизайн|майстерн|джарвіс|jarvis");

const FIX = word("виправ|полагод|онов|прибер|зміни|перероби|покращ|заміни|перенеси");

/** Where this belongs. In doubt it is a conversation: that never creates the wrong thing. */
export function intentOf(text: string): Intent {
  const t = text.trim();
  if (t.length < 5 || TALK.test(t) || t.endsWith("?")) return "talk";
  const made = MAKE.test(t), start = t.split(/\s+/u).slice(0, 3).join(" ");
  if (APP.test(t)) return made || FIX.test(t) ? "dev" : "talk";
  const about = (what: RegExp) => what.test(t) && (made || what.test(start));
  if (about(TUBE)) return "youtube";
  if (about(COURSE)) return "course";
  if (about(SERIES)) return "series";
  if (about(LESSON)) return "lesson";
  return "talk";
}
export const forAdults = (text: string) => ADULT.test(text) && !word("дит|діт|доньк|дочк|школяр|підліт").test(text);

const NUMBERS: Record<string, number> = { два: 2, дві: 2, двох: 2, три: 3, трьох: 3, чотири: 4, чотирьох: 4, "п’ять": 5, "п'ять": 5, "п’яти": 5, "п'яти": 5, шість: 6, шести: 6, сім: 7, семи: 7, вісім: 8, восьми: 8, "дев’ять": 9, "дев'ять": 9, десять: 10, десяти: 10, дванадцять: 12, дванадцяти: 12 };
const COUNT = new RegExp(`(?<![\\p{L}\\d])(\\d{1,2}|${Object.keys(NUMBERS).join("|")})[\\s-]+(?:\\p{L}+\\s+)?(?:урок|модул|сері|епізод|відео|частин)`, "iu");
const countIn = (text: string) => { const n = COUNT.exec(text)?.[1]?.toLowerCase(); return n ? NUMBERS[n] ?? Number(n) : null; };
const minutesIn = (text: string) => { const n = Number(/(\d{1,2})\s*(?:хв|хвилин)/iu.exec(text)?.[1]); return n >= 1 && n <= 12 ? n : null; };

/** «Створи урок про дроби» → «Дроби». The whole wish stays in the description. */
export function titleOf(text: string): string {
  const first = text.trim().split(/(?<=[.!?…])\s|\n/u)[0]!.replace(/[.!…]+$/u, "");
  const bare = first
    .replace(/^(?:джарвіс\p{L}*[,!]?\s+)?(?:будь ласка[,]?\s+)?/iu, "")
    .replace(/^(?:(?:створи|створіть|зроби|зробіть|підготуй|підготуйте|згенеруй|розроби|склади|напиши|хочу|потрібен|потрібна|потрібно|давай)\p{L}*\s+)+/iu, "")
    .replace(/^(?:(?:мені|нам|доньці|дитині|новий|нову|короткий|коротку|цікавий|цікаву|озвучен\p{L}*)\s+)*/iu, "")
    .replace(/^(?:відео)?(?:урок|курс|презентаці|мультсеріал|мультфільм|серіал|сері|сценарі)\p{L}*(?:\s+для\s+(?:дорослих|дітей|дитини|доньки))?(?:\s+(?:з|із|на)\s+[\p{L}\d’']+\s+(?:урок|модул|сері|епізод|відео)\p{L}*)?(?:\s+(?:мультфільм|відео)\p{L}*)?\s*(?:про|на тему|за темою|по темі|[:—–-])?\s*/iu, "")
    // «з математики про дроби», «динозаврів на 5 серій по 3 хвилини»: the form has its own fields for these.
    .replace(/^(?:з|із|зі)\s+[\p{L}’']+(?:\s+[\p{L}’']+)?\s*(?:про|на тему|:)\s*/iu, "")
    .replace(/,?\s+(?:(?:на|з|із|по)\s+)?(?:\d{1,2}|[\p{L}’']+)\s+(?:урок|модул|сері|епізод|відео|хвилин|хв)\p{L}*\.?(?:\s+по\s+\d{1,2}\s*хв\p{L}*\.?)?$/iu, "")
    .trim();
  const title = bare.length >= 3 ? bare : first.trim();
  const cut = title.length > 120 ? `${title.slice(0, 119).replace(/\s+\S*$/u, "")}…` : title;
  return cut.charAt(0).toLocaleUpperCase("uk") + cut.slice(1);
}

export interface Subject { id: string; name: string }
/** Only when every word of exactly one name is there; otherwise the studio decides by the topic, as before. */
export function subjectIn(text: string, subjects: readonly Subject[]): string | null {
  const hits = subjects.map(s => ({ s, stems: s.name.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 3).map(w => w.slice(0, Math.max(4, w.length - 2))) }))
    .filter(({ stems }) => stems.length > 0 && stems.every(stem => word(stem).test(text)))
    .sort((a, b) => b.stems.length - a.stems.length);
  return hits.length && hits[0]!.stems.length !== hits[1]?.stems.length ? hits[0]!.s.id : null;
}

export type TaskGuess = Pick<Task, "title" | "count" | "subjectId" | "format" | "minutes">;
export function guessTask(kind: TaskKind, text: string, subjects: readonly Subject[]): TaskGuess {
  const n = countIn(text);
  return {
    title: text.trim() ? titleOf(text) : "",
    count: kind === "lesson" ? 1 : kind === "series" ? Math.min(n ?? 5, SCENARIO_MAX_EPISODES) : n && n >= 2 ? Math.min(n, 60) : forAdults(text) ? 4 : COURSE_DEFAULT_LESSONS,
    subjectId: kind === "lesson" || kind === "course" ? subjectIn(text, subjects) : null,
    format: word("мульт").test(text) ? "cartoon" : word("реалістичн|художн|реконструкц").test(text) ? "realistic" : "documentary",
    minutes: minutesIn(text) ?? 5,
  };
}

const usd = (n: number) => `$${n.toFixed(n < 1 ? 2 : 0).replace(".", ",")}`;
/** What starting costs and where it stops. Creating the task itself is free. */
export function startCost(kind: TaskKind, count: number): { button: string; note: string } {
  if (kind === "lesson") return { button: `Запустити, до ${usd(LESSON_ESTIMATE_USD)}`, note: `Орієнтовно до ${usd(LESSON_ESTIMATE_USD)} разом з ілюстраціями й озвученням. Готовий урок чекатиме на твій перегляд.` };
  if (kind === "series") return { button: `Почати з аналізу, ${usd(SCENARIO_BRIEF_ESTIMATE_USD)}`, note: `Спершу лише аналіз теми. План і сценарії (≈ ${usd(SCENARIO_EPISODE_ESTIMATE_USD)} за відео) запускаєш потім сам.` };
  return { button: "Почати з плану", note: `Спершу лише план, він чекатиме на твоє «так». Увесь курс — орієнтовно ${usd(count * COURSE_LESSON_ESTIMATE_USD)}.` };
}

/** The same request the studio form makes with its defaults. */
export function studioValues(t: Task, grade: number, subjectName: string | null): StudioRequest {
  const adult = t.kind === "adult", many = t.kind !== "lesson";
  const learns = !adult && subjectName ? (/англій/iu.test(subjectName) ? "en" as const : /німець/iu.test(subjectName) ? "de" as const : null) : null;
  return {
    mode: "course", targetLanguage: learns, title: t.title, idea: t.text, sourceText: "",
    subjectId: adult ? null : t.subjectId, topicId: null, materialId: null, pageFrom: null, pageTo: null,
    age: adult ? 18 : 12, grade: adult ? 12 : grade, lessonCount: many ? t.count : 1, minutes: adult ? 20 : 12,
    budgetUsd: many ? courseStudioBudget(t.count) : 3, output: "presentation",
    ...(many ? { narratedDeck: false } : {}),
    ...(adult ? { audience: "adult" as const, language: "uk" as const, alsoEnglish: false } : {}),
  };
}

export function seriesRequest(t: Task): ScenarioRequest {
  const format: ScenarioFormat = t.format, adults = forAdults(t.text);
  return {
    title: t.title, idea: t.text, kind: format === "cartoon" ? "cartoon" : "explainer", format,
    audience: adults ? "adults" : "kids", age: adults ? "adult" : "10-14",
    episodes: t.count, minutes: t.minutes, minutesMax: t.minutes, sourceText: "", notes: "", consistent: true, continues: [],
  };
}
