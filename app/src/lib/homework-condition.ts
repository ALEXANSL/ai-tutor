/** Child Hub T15: a task given only by its number has no condition to work from. No model is asked here. */
import { schoolPageRanges } from "./eschool-topic-focus";

const NUMBER = String.raw`\d+(?:\.\d+)?`;
/** Words around a reference that say nothing about the condition itself. */
const GENERIC = /^(?:вправ|завд(?:ан|$)|задач|впр|прикл|номер|стор|підруч|параграф|зроб|викон|розв|допомо|письмов|усно|домашн|будь|ласка|мені|треба|потрібн|повтор|вивч|прочит|опрац|правил|для|або)/u;

/** «вправа 245, 247», «№ 5–7», «завд. 4»: the numbers of the exercises. */
export function exerciseNumbers(text: string): string[] {
  const found = new Set<string>();
  const list = new RegExp(String.raw`(?:(?<!\p{L})(?:вправ\p{L}*|впр|завдан\p{L}*|завд|задач\p{L}*|приклад\p{L}*|номер\p{L}*)\.?|№{1,2})\s*№?\s*(${NUMBER}(?:\s*(?:\([^)\n]{0,20}\))?\s*(?:,|;|і|та|–|—|-)\s*№?\s*${NUMBER})*)`, "giu");
  for (const match of text.matchAll(list)) {
    const bare = match[1]!.replace(/\([^)]*\)/g, " ");
    for (const part of bare.matchAll(new RegExp(String.raw`(${NUMBER})(?:\s*[–—-]\s*(${NUMBER}))?`, "g"))) {
      const from = Number(part[1]), to = part[2] ? Number(part[2]) : from;
      if (Number.isInteger(from) && Number.isInteger(to) && to > from && to - from <= 20) for (let n = from; n <= to; n++) found.add(String(n));
      else { found.add(part[1]!); if (part[2]) found.add(part[2]); }
    }
  }
  return [...found];
}

/** True when the text names exercises and says nothing else. In doubt false: a real condition is never held back. */
export function onlyExerciseNumbers(text: string): boolean {
  return exerciseNumbers(text).length > 0 && !(text.toLocaleLowerCase("uk").match(/\p{L}{3,}/gu) ?? []).some(word => !GENERIC.test(word)) && !/[=+*<>√]|\d\s*:\s*\d|\\frac/.test(text);
}

/** What confirms the condition of a bare number: the exercise in the lesson's own materials, or a page of its textbook. */
export function exerciseSource(text: string, source: { exercises: readonly string[]; pages: readonly number[] }): { status: "clear" } | { status: "pages"; pages: number[] } | { status: "missing" } {
  if (!onlyExerciseNumbers(text)) return { status: "clear" };
  const known = new Set(source.exercises.flatMap(label => label.match(new RegExp(NUMBER)) ?? []));
  if (exerciseNumbers(text).every(number => known.has(number))) return { status: "clear" };
  const named = schoolPageRanges(text).flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i));
  return named.length > 0 && named.length <= 2 && named.every(page => source.pages.includes(page)) ? { status: "pages", pages: named } : { status: "missing" };
}
export const MISSING_CONDITION = "Тут є лише номер вправи, а її умови в матеріалах уроку немає. Додай фото, обери сторінку підручника або встав текст умови, щоб репетитор не вгадував.";
