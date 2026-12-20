/**
 * Alex 2026-12-09 («давай уважніше, а то так можна такого понаписувати що канал буде заблоковано»):
 * the last check before ANY text goes public on YouTube (titles, descriptions, tags, playlists, the
 * channel's About). Deterministic, no AI: it blocks text that is not written for viewers (the parent's
 * request to the AI, prompts, briefs, picture notes), the channel's own forbidden claims and labels,
 * and things YouTube's rules for a kids' channel punish (outside links, contacts other than the
 * channel's mailbox, spammy tags). On a problem the publish step throws and nothing is sent.
 */
import { FEEDBACK_EMAIL } from "./youtube-metadata";

const INTERNAL: [RegExp, string][] = [
  [/(^|[\s«"(])я\s+(хочу|хотів би|хотіла б)\b/iu, "прохання до ШІ («Я хочу…»)"],
  [/пробн\p{L}*\s+прое?є?кт/iu, "службова примітка («пробний проєкт»)"],
  [/(створи|згенеруй|напиши|знайди)\s+(\d+|топ|мені|сценар)/iu, "команда для ШІ («створи / знайди…»)"],
  [/сценар(ій|ії|іїв|ію)\b/iu, "слово «сценарій» (службовий текст Майстерні)"],
  [/генераці\p{L}*\s+(має|повинна)/iu, "вимога до генерації"],
  [/мова\s+зрозуміла\s+дітям/iu, "вимога до тексту з завдання"],
  [/^\s*(картинка|кадр|сцена \d+|scene \d+)\s*:/imu, "нотатка для картинки"],
  [/\{\{|\}\}|\[\[|<\/?[a-z]+[^>]*>/i, "розмітка або шаблон"],
  [/\b(TODO|FIXME|lorem ipsum|undefined|null|NaN)\b/u, "технічне сміття"],
];
const PROMPT: [RegExp, string] = [/\b(prompt|промпт\p{L}*|visual\s*prompt|system\s*message)\b/iu, "промпт"];
/**
 * D-243 (EN ChatGPT course, 2026-12-20): in a course about AI «prompt» is the subject itself (the EN
 * module 1 description was refused for its own heading «Prompts from the video…» and for chapters
 * such as «A good prompt»). In adult AI-course texts the bare word passes; «visual prompt», «system
 * message/prompt» and every other rule still block.
 */
const PROMPT_AI_COURSE: [RegExp, string] = [/\b(visual\s*prompt|image\s*prompt|system\s*(message|prompt))\b/iu, "промпт"];
const RULES: [RegExp, string][] = [
  [/за\s+програмою\s+нуш/iu, "«за програмою НУШ» (Алекс не вчитель, D-154)"],
  [/(^|\s)урок\s*№?\s*\d+/iu, "номер уроку («Урок N»)"],
  [/§|параграф\s*\d+/iu, "номер параграфа"],
  [/діагностичн\p{L}*\s+робот/iu, "шкільна мітка «діагностична робота»"],
];
const SPAM: [RegExp, string][] = [
  [/https?:\/\/(?!(www\.)?(youtube\.com|youtu\.be)\/)\S+/iu, "посилання на сторонній сайт"],
  [/(\+?\d[\d\s()-]{8,}\d)/u, "номер телефону"],
  [/(підпис|лайк|коментар)\p{L}*[^.!?\n]{0,40}(виграй|приз|розіграш|гроші)/iu, "заклик за винагороду"],
];

/** The first reason this text must not go public, or null. `kind` tunes length limits YouTube enforces. */
export function publicTextProblem(text: string, kind: "title" | "description" | "tag" | "playlist-title" = "description", allowedLinks: string[] = [], aiCourse = false): string | null {
  // D-237: a news video names its primary sources; only those exact links pass, any other link still blocks.
  let value = text ?? "";
  for (const link of allowedLinks) if (/^https:\/\/\S+$/.test(link)) value = value.split(link).join(" ");
  if (kind === "title" || kind === "playlist-title") {
    if (!value.trim()) return "порожня назва";
    if (value.length > (kind === "title" ? 100 : 150)) return "задовга назва";
    if (/[<>]/.test(value)) return "кутові дужки в назві";
  }
  if (kind === "description" && value.length > 5000) return "задовгий опис";
  for (const email of value.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []) if (email.toLowerCase().replace(/\.+$/, "") !== FEEDBACK_EMAIL) return `стороння адреса пошти (${email})`;
  for (const [re, why] of [...INTERNAL, aiCourse ? PROMPT_AI_COURSE : PROMPT, ...RULES, ...SPAM]) if (re.test(value)) return why;
  return null;
}

export class UnsafePublicText extends Error {}

/** Throws before publishing when any piece is not fit for viewers. */
export function assertPublicText(parts: { title?: string; description?: string; tags?: string[]; playlistTitle?: string; allowedLinks?: string[]; aiCourse?: boolean }) {
  const checks: [string | undefined, Parameters<typeof publicTextProblem>[1], string][] = [
    [parts.title, "title", "назва"], [parts.playlistTitle, "playlist-title", "назва плейлиста"], [parts.description, "description", "опис"],
    ...(parts.tags ?? []).map(t => [t, "tag", "тег"] as [string, "tag", string]),
  ];
  for (const [value, kind, label] of checks) {
    if (value === undefined) continue;
    const problem = publicTextProblem(value, kind, kind === "description" ? parts.allowedLinks : [], parts.aiCourse);
    if (problem) throw new UnsafePublicText(`Не викладено: ${label} не пройшла перевірку безпеки — ${problem}.`);
  }
  if ((parts.tags ?? []).join(",").length > 480) throw new UnsafePublicText("Не викладено: забагато тегів.");
}
