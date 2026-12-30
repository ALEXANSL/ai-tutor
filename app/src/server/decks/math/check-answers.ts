import { boardArithmeticFixes, checkRelation } from "./arithmetic";

/**
 * D-180 check_answers (maths brainstorm 2026-12-08): before a maths deck is published, code
 * recomputes every number the AI wrote — the board lines and the plain-text equalities and
 * comparisons on the slide ("3/8 < 3/4", "0,5 = 1/2"). The brainstorm named it check_answers.py;
 * it lives here in TypeScript because the server runs on Node (Vercel), with no Python.
 * Only what can be computed exactly is checked: never a false alarm.
 */

type Fix = { slide: number; problem: string; fix: string };
export type MathCheckSlide = { heading?: string; takeaway?: string; screen?: string; caption?: string; board?: { tex: string }[] };

const NUM = String.raw`\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?`;
const TERM = String.raw`(?:\(?\s*${NUM}\s*\)?(?:\s*[+\-−·×:*]\s*\(?\s*${NUM}\s*\)?)*)`;
const CHAIN = new RegExp(String.raw`(?<![\d.,/\p{L}+\-−·×:*(=<>≤≥≠])(?<![\d+\-−·×:*(=<>≤≥≠]\s+)${TERM}(?:\s*[=<>≤≥≠]\s*${TERM})+(?![\d/\p{L}])`, "gu");

/** The equalities and comparisons written as plain text on a slide ("3/8 < 3/4", "2 · 6 = 12"). */
export function textRelations(text: string): string[] {
  // "2, 3 і 4" is a list, not a decimal: a comma followed by a space ends the chunk.
  // "21 980" is one number: without joining its groups 219,8 · 100 = 21 980 read as "= 21".
  // A slash right after it means a mixed number: "1 125/200" stays as it is.
  const joined = text.replace(/(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d|\/)/gu, number => number.replace(/\D/gu, ""));
  return joined.split(/[,;]\s|\n/u).flatMap(part => part.match(CHAIN) ?? []).map(s => s.trim().replace(/[.,]$/u, ""));
}

function textFixes(slides: MathCheckSlide[]): Fix[] {
  const fixes: Fix[] = [];
  slides.forEach((slide, index) => {
    for (const text of [slide.heading, slide.takeaway, slide.screen, slide.caption]) {
      for (const relation of textRelations(text ?? "")) {
        const check = checkRelation(relation.replace(/\//gu, ":").replace(/−/gu, "-"));
        if (check && !check.ok) fixes.push({
          slide: index + 1,
          problem: `Неправильна рівність чи порівняння в тексті слайда: ${relation}`,
          fix: "Перерахуй ці числа й виправ текст слайда, дошку й слова диктора, щоб усе було правильно.",
        });
      }
    }
  });
  return fixes;
}

/** Every wrong number the code can find on a maths deck, as review fixes (slide numbers from 1). */
export function checkAnswers(slides: MathCheckSlide[]): Fix[] {
  return [...boardArithmeticFixes(slides), ...textFixes(slides)].slice(0, 20);
}
