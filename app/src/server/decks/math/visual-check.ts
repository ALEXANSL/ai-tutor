import type { MathDeckFormat } from "@/lib/math-deck";
import { hasDrawing, type Sketch } from "@/lib/lesson-slide-plan";

/** D-165 (Alex 2026-12-07): "we explain quantities and measures, use terms, but never show them".
 * A code check after the reviewer: every textbook problem starts with a drawing, and every slide that
 * talks about a shape, a measure or a quantity shows one. Missing drawings become editor fixes. */
export interface MathDraftSlide { heading?: string; narration?: string; board?: { note: string; tex: string }[]; sketch?: Sketch; figure?: string }

/** Words that name something one can draw: shapes, their parts, measures, the number line, parts of a whole. */
const w = (word: string) => `(?<!\\p{L})${word}(?!\\p{L})`;
export const DRAWABLE = new RegExp([
  "круг", w("кол[оау]"), "радіус", "діаметр", "хорд", "площ", "периметр", "прямокутник", "квадрат", "трикутник", "многокутник",
  w("кут(а|и|ів|ом)?"), "градус", "відріз", "промен", "промін", w("прям(а|ої|у)"), "координат", "куб", "паралелепіпед", "призм", "піраміда",
  "циліндр", "конус", w("кул(я|і|ю)"), "об[’']єм", "довжин", "ширин", "висот", "сантиметр", "міліметр", "метр", w("см"), w("мм"), w("дм"), w("км"),
  "масштаб", "\\d\\s*%", "частин", "дріб", "дроб", "відсот", "пропорц", "діаграм", "симетр",
].join("|"), "iu");

const drawn = (s: MathDraftSlide) => !!s.figure?.trim() || hasDrawing(s.sketch);
const text = (s: MathDraftSlide) => [s.heading, s.narration, ...(s.board ?? []).map(l => `${l.note} ${l.tex}`)].join(" ");

export function missingSketchFixes(slides: MathDraftSlide[], format: MathDeckFormat) {
  const fixes: { slide: number; problem: string; fix: string }[] = [];
  slides.forEach((slide, i) => {
    if (drawn(slide)) return;
    // D-180: problems are "Задача 1, 2…" in the deck (rephrased); older decks say "Задача № 131".
    const number = (heading?: string) => heading?.match(/задач[аі]\s*(?:№\s*)?(\d+)/iu)?.[1];
    const own = number(slide.heading);
    const startsProblem = format === "problems" && !!own && number(slides[i - 1]?.heading) !== own;
    const explains = (slide.board?.length ?? 0) > 0 && DRAWABLE.test(text(slide));
    if (!startsProblem && !explains) return;
    fixes.push({
      slide: i + 1,
      problem: startsProblem ? "Задача без рисунка: дитина не бачить, про що задача." : "Слайд пояснює фігуру, величину чи вимір, але нічого не показує.",
      fix: "Додай рисунок у sketch.figures: назви вид (числова пряма, термометр, смужка частин, круг, прямокутник, трикутник…) і точні числа, координати порахує програма; кольором виділи те, про що говорить голос. Голос має казати «подивись на рисунок» лише про те, що на ньому є.",
    });
  });
  return fixes.slice(0, 16);
}
