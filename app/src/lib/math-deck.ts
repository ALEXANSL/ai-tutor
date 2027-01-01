import { z } from "zod";
import { boardLineSchema, outlineSchema, pictureOrder, sketchSchema } from "./lesson-slide-plan";

/** D-159 (Alex 2026-12-05): maths lessons as modules. "theory" — a bright lesson on one topic with
 * worked examples; "problems" — textbook problems № xxx–yyy solved school-style on a board;
 * "summary" — once every few adjacent topics, the theory of all of them with examples. */
export const MATH_DECK_FORMATS = ["theory", "problems", "summary"] as const;
export type MathDeckFormat = (typeof MATH_DECK_FORMATS)[number];
export const MATH_FORMAT_LABELS: Record<MathDeckFormat, string> = {
  theory: "Теорія з прикладами",
  problems: "Розв’язування задач з підручника",
  summary: "Підсумок кількох суміжних тем",
};

export const isMathSubject = (name: string) => /математ|алгебр|геометр/iu.test(name);

/** D-159: 4–6 problems keep one deck at 10–15 minutes; more than 8 would not hold attention. */
export const MATH_PROBLEMS_RECOMMENDED = { min: 4, max: 6 } as const;
export const MATH_PROBLEMS_MAX = 8;

/** "107–110, 115" → ["107","108","109","110","115"]. Sub-numbers like "120.1" stay as written. */
export function parseProblemNumbers(input: string): string[] {
  const out: string[] = [];
  const clean = input.replace(/№/gu, " ").replace(/\s*[–—-]\s*/gu, "-");
  for (const raw of clean.split(/[,;\s]+/u).map(p => p.trim()).filter(Boolean)) {
    const range = raw.match(/^(\d+)-(\d+)$/u);
    if (range) {
      const a = Number(range[1]), b = Number(range[2]);
      if (b < a || b - a > 40) throw new Error(`Неправильний діапазон задач «${raw}».`);
      for (let n = a; n <= b; n++) out.push(String(n));
    } else if (/^\d+(\.\d+)?\*?$/u.test(raw)) out.push(raw.replace(/\*$/u, ""));
    else throw new Error(`Не розумію номер задачі «${raw}». Пиши так: 107–110, 115.`);
  }
  return [...new Set(out)];
}

/** The teacher of a maths deck writes the board of each slide along with the voice; `figure` names
 * a textbook figure of the problem to show beside it ("" for none). */
const mathExtra = { board: z.array(boardLineSchema), figure: z.string(), sketch: sketchSchema };
export const mathScriptSchema = z.object({ slides: z.array(z.object({ screen: z.string(), ...pictureOrder }).extend(outlineSchema.shape.slides.element.omit({ example: true }).extend(mathExtra).shape)) });
/** A maths slide as it is stored in the plan. */
export const mathOutlineSchema = z.object({ slides: z.array(outlineSchema.shape.slides.element.omit({ example: true }).extend(mathExtra)) });
/** The editor of a maths deck returns the slides with their boards and picture orders. */
export const editedMathOutlineSchema = z.object({ slides: z.array(mathOutlineSchema.shape.slides.element.extend(pictureOrder)) });
