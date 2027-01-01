import { quizLetters } from "./slide-quiz";
import { hasDrawing, type LessonSlide } from "./lesson-slide-plan";

/**
 * D-265 (Alex 2026-12-30): the reviewer judged maths lessons without seeing their boards, drawings and
 * cards, so eight of nine «critical» remarks on one lesson were about things that were on the slide.
 * This is the slide as the viewer sees it, in words: everything the app draws goes to the reviewer.
 * The labels of a drawing go with their coordinates: without them (until 2026-12-31) nobody could see
 * that a number stood in a wrong place on its line. A drawing made from figures is exact by construction,
 * so its data go instead of pixels.
 */
const SVG_MAX = 12000;

export function slideOnScreen(slide: LessonSlide) {
  const board = slide.board?.filter(line => line.note.trim() || line.tex.trim());
  const sketch = hasDrawing(slide.sketch) ? slide.sketch! : undefined;
  const example = slide.example && slide.example.kind !== "none" ? slide.example : undefined;
  const visual = slide.visual;
  const labels = visual?.kind === "map" ? visual.labels?.map(label => label.name) : undefined;
  const letters = quizLetters(!/[А-яІіЇїЄєҐґ]/u.test(slide.heading + slide.narration));
  return {
    heading: slide.heading,
    ...(slide.takeaway ? { takeaway: slide.takeaway } : {}),
    ...(slide.caption ? { caption: slide.caption } : {}),
    ...(slide.promise?.length ? { list: slide.promise } : {}),
    ...(board?.length ? { board } : {}),
    ...(sketch ? { drawing: sketch.figures?.length ? { figures: sketch.figures } : { svg: sketch.svg.slice(0, SVG_MAX), labels: sketch.labels } } : {}),
    ...(slide.diagram?.items.length ? { diagram: { layout: slide.diagram.layout, items: slide.diagram.items } } : {}),
    ...(example ? { example } : {}),
    ...(slide.quiz ? { options: { shown: slide.quiz.options.map((option, n) => `${letters[n]}) ${option}`), right: letters[slide.quiz.correct - 1] ?? "", rightIsShown: slide.quiz.reveal } } : {}),
    ...(labels?.length || (slide.visualType === "map" && slide.places?.length) ? { mapPlaces: labels?.length ? labels : slide.places!.map(place => place.name) } : {}),
    ...(slide.visualType === "map" && slide.map?.route ? { mapRoute: "стрілки від місця до місця за порядком номерів" } : {}),
    ...(slide.visualType === "map" && slide.map?.areas.length && !visual?.path ? { mapAreas: slide.map.areas } : labels && slide.map?.areas.length ? { mapAreas: slide.map.areas.map(({ name, countries, outline }) => ({ name, countries, outline })).filter(area => labels.includes(area.name.trim().slice(0, 40))) } : {}),
    picture: slidePicture(slide),
    ...(slide.cover || slide.outro ? { madeByApp: true } : {}),
    ...(slide.reading ? { reading: true } : {}),
  };
}

/** What the picture is: what the picture check really saw on it, or what is planned while there is none. */
function slidePicture(slide: LessonSlide) {
  const visual = slide.visual;
  if (visual?.path) return { kind: visual.kind === "diagram" ? "ai" : visual.kind, ...(visual.credit ? { credit: visual.credit } : {}),
    ...(slide.seen ? { seen: slide.seen } : slide.imagePrompt || slide.photoQuery ? { planned: slide.imagePrompt || slide.photoQuery } : {}) };
  if (visual || slide.visualType === "none" || slide.visualType === "map") return { kind: visual?.kind === "map" ? "map" : "none" };
  const planned = slide.visualType === "photo" ? [slide.photoQuery, slide.imagePrompt].filter(Boolean).join(" / ") : slide.imagePrompt;
  return planned ? { kind: slide.visualType ?? "ai", planned } : { kind: "none" };
}
