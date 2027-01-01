import { z } from "zod";
import { slideQuizSchema } from "./slide-quiz";
import { figureSchema } from "./exact-figures";

/** Legacy (before ADR-050): abstract shapes drawn when no photo was found. Kept
 * only so plans saved by older decks still parse; nothing draws them anymore. */
const mark = z.object({
  shape: z.enum(["ellipse", "rect", "triangle", "line"]),
  x: z.number(), y: z.number(), width: z.number(), height: z.number(),
  color: z.enum(["ink", "teal", "gold", "clay", "pale"]),
});
/** ADR-051: what kind of picture explains this slide. */
export const slideVisualTypeSchema = z.enum(["map", "photo", "illustration", "diagram", "none"]);
const place = z.object({ name: z.string(), lat: z.number(), lon: z.number() });
/** D-265 (Alex 2026-12-30): a map also shows the way (`route`: arrows from place to place, in their order) and
 * coloured lands. An area is made of today's countries (English names) and/or an outline of points around it. */
export const mapDetailsSchema = z.object({
  route: z.boolean(),
  areas: z.array(z.object({ name: z.string(), countries: z.array(z.string()), outline: z.array(z.object({ lat: z.number(), lon: z.number() })) })),
});
export type MapDetails = z.infer<typeof mapDetailsSchema>;
export const NO_MAP: MapDetails = { route: false, areas: [] };
/** D-165 (Alex 2026-12-07: "we explain quantities and measures but never show them"): a drawing made
 * by code — shapes only as SVG in an 800×600 box (circle, radius, sides, shaded area, layers of the Earth,
 * a cell…), the Ukrainian labels as slide text at points of that box. "" svg = none. D-265: every subject. */
const drawnSketch = z.object({ svg: z.string(), labels: z.array(z.object({ text: z.string(), x: z.number(), y: z.number() })) });
/** `figures`: exact drawings named by their numbers; code computes every coordinate (lib/exact-figures.ts).
 * They come first: a svg written by hand is only for what no figure kind can show. */
export const sketchSchema = drawnSketch.extend({ figures: z.array(figureSchema).default([]) });
/** Drawings saved before `figures` existed have none. */
const storedSketchSchema = drawnSketch.extend({ figures: z.array(figureSchema).optional() });
export type Sketch = z.infer<typeof storedSketchSchema>;
export const NO_SKETCH = { svg: "", labels: [], figures: [] } satisfies Sketch;
export const hasDrawing = (sketch: Sketch | undefined) => !!sketch && (!!sketch.svg.trim() || !!sketch.figures?.length);
/** D-147: a graphic explanation drawn by code with real Ukrainian text (no AI picture, no cost):
 * steps (a sequence with arrows), compare (two columns side by side) or cards (2–5 parts of a whole).
 * D-265: bars (a bar chart) and scale (points on a line) are drawn to scale: `note` is the number with its unit. */
export const slideDiagramSchema = z.object({
  layout: z.enum(["steps", "compare", "cards", "bars", "scale"]),
  items: z.array(z.object({ title: z.string(), note: z.string() })),
});
export type SlideDiagram = z.infer<typeof slideDiagramSchema>;
/** Layouts drawn to scale from the numbers in `note`; no picture stands beside them. */
export const EXACT_LAYOUTS: ReadonlySet<string> = new Set(["bars", "scale"]);
/** The number in «1 204,5 мм», «−3 °C» or «356 р. до н. е.» (years before our era are negative). */
export function diagramNumber(note: string): number | undefined {
  const found = /([-−–]?)\s?(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,](\d+))?/u.exec(note);
  if (!found) return undefined;
  const value = Number(`${found[2]!.replace(/\D/gu, "")}.${found[3] ?? "0"}`);
  return found[1] || /до\s*н\.?\s*е|\bBCE?\b/iu.test(note) ? -value : value;
}
/** D-195 (Alex 2026-12-15: "an HTML lesson without a single line of code"): a real example drawn by
 * code on the slide. kind "code": a code editor with line numbers and colours (`language`: html, css,
 * javascript, python, scratch, text…); for HTML with `showResult` the app draws the page beside it in
 * a browser window, for other languages `result` is what the program prints. kind "text": an example
 * sentence, word or rule written large, `highlight` fragments marked, `result` the short explanation
 * under it. "none": no example (source empty). */
export const slideExampleSchema = z.object({
  kind: z.enum(["none", "code", "text"]),
  language: z.string(),
  source: z.string(),
  highlight: z.array(z.string()),
  showResult: z.boolean(),
  result: z.string(),
});
export type SlideExample = z.infer<typeof slideExampleSchema>;
export const NO_EXAMPLE: SlideExample = { kind: "none", language: "", source: "", highlight: [], showResult: false, result: "" };
const outlineSlide = z.object({
  heading: z.string(), takeaway: z.string(), caption: z.string(),
  /** map: places named on the slide; photo: a real object (monument, artefact, portrait, mineral); illustration: a scene; none: no picture. */
  visualType: slideVisualTypeSchema,
  /** Ukrainian place names with coordinates, for visualType "map"; empty otherwise. */
  places: z.array(place),
  map: mapDetailsSchema,
  photoQuery: z.string(),
  /** English scene description for the image model; empty when a picture would mislead (exact maths, formulas). */
  imagePrompt: z.string(),
  /** visualType "diagram": the code-drawn graphic; empty items otherwise. */
  diagram: slideDiagramSchema,
  /** D-265: an exact labelled drawing (visualType "none"); empty svg otherwise. */
  sketch: sketchSchema,
  /** D-195: the code or text example shown on the slide (kind "none" when there is none). */
  example: slideExampleSchema,
  /** D-267: a question with answer options; the program sets the letters and marks the right one. */
  quiz: slideQuizSchema,
  narration: z.string(),
});
export const outlineSchema = z.object({ slides: z.array(outlineSlide) });
/** D-268: whoever writes or rewrites a slide says item by item what its picture must show; without this field in
 * the answer form the order is lost and the author is asked for it again in vain. */
export const pictureOrder = { mustShow: z.array(z.string()) };
export const editedOutlineSchema = z.object({ slides: z.array(outlineSlide.extend(pictureOrder)) });
/** D-159: one line of a maths "board" (a school notebook drawn by code): a formula in LaTeX and/or
 * a short Ukrainian note before it ("Розв'язання", "Відповідь:"). Text in Cyrillic never goes into tex. */
export const boardLineSchema = z.object({ note: z.string(), tex: z.string() });
export type BoardLine = z.infer<typeof boardLineSchema>;
/** Chooses the visuals for plans saved before ADR-051 (they have no visualType). */
export const slideVisualsSchema = z.object({ visuals: z.array(outlineSlide.pick({ visualType: true, places: true, map: true, photoQuery: true, imagePrompt: true, diagram: true, sketch: true, caption: true })) });
/** ADR-050: the picture actually placed on the slide, stored privately in `course_assets`. */
export const slideVisualSchema = z.object({
  /** D-203: "screen" — the course author's own screenshot, shown whole (never cropped or re-generated). */
  kind: z.enum(["ai", "photo", "map", "diagram", "example", "screen", "none"]),
  path: z.string().optional(),
  /** kind "map": Ukrainian names placed by the slide layout, at 0–1 of the picture. */
  labels: z.array(z.object({ name: z.string(), x: z.number(), y: z.number(), area: z.boolean().optional(), water: z.boolean().optional() })).optional(),
  credit: z.string().optional(),
  sourceUrl: z.string().optional(),
});
export type SlideVisual = z.infer<typeof slideVisualSchema>;
export const slidePlanSchema = z.object({ slides: z.array(outlineSlide.extend({
  cover: z.literal(true).optional(),
  /** D-176: the title slide's «що дізнаєшся» items (shown under the title and said by the voice). */
  promise: z.array(z.string()).optional(),
  /** D-176: the closing slide that invites the viewer to the subject's playlist. */
  outro: z.literal(true).optional(),
  visualType: slideVisualTypeSchema.optional(),
  places: z.array(place).optional(),
  map: mapDetailsSchema.optional(),
  imagePrompt: z.string().optional(),
  diagram: slideDiagramSchema.optional(),
  example: slideExampleSchema.optional(),
  quiz: slideQuizSchema.optional(),
  /** D-268: what must be seen on the ordered picture, item by item; the picture check answers for each. */
  mustShow: z.array(z.string()).optional(),
  /** D-267: the picture was made once more because the first one did not show what was ordered. */
  redrawn: z.boolean().optional(),
  /** D-159: maths board lines; a slide with a board is drawn as a notebook page without a picture. */
  board: z.array(boardLineSchema).optional(),
  /** D-165: the code-drawn maths drawing of the slide (shown beside the board, or as its picture). */
  sketch: storedSketchSchema.optional(),
  /** D-159: the asset key of a textbook figure shown on the slide (its picture is `visual`). */
  figure: z.string().optional(),
  /** D-147: the narration was checked against the picture actually placed on the slide. */
  looked: z.boolean().optional(),
  /** D-265: what is really on the placed picture, in the words of the picture check. */
  seen: z.string().optional(),
  /** D-265: the picture check's own doubt about this picture (a hint for the reviewer). */
  doubt: z.string().optional(),
  /** D-265: the reviewer accepted this picture together with the slide's text. */
  pictureOk: z.boolean().optional(),
  /** The reviewer rejected every picture, so the slide goes without one on purpose. */
  pictureOff: z.boolean().optional(),
  /** D-158: the narration is the author's text read verbatim; no model may shorten or rewrite it. */
  reading: z.boolean().optional(),
  drawing: z.array(mark).optional(),
  visual: slideVisualSchema.optional(),
})) });
export type LessonSlidePlan = z.infer<typeof slidePlanSchema>;
export type LessonSlide = LessonSlidePlan["slides"][number];
