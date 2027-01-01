/**
 * Free tools for lessons written and reviewed in the subscriptions. Nothing here calls a paid API.
 *   npm run lesson -- check  lesson.json               what code can find: numbers, drawings, board, lost parts
 *   npm run lesson -- render lesson.json slides.pptx   the slides exactly as the app draws them
 *   npm run lesson -- hash   lesson.json               the fingerprint a review belongs to
 *   npm run lesson -- accept lesson.json review.json   may this lesson go to the app
 */
import { readFileSync, writeFileSync } from "node:fs";
import { lessonHash, readLesson, reviewProblems, reviewSchema } from "@/lib/lesson-package";

async function main() {
  const [command, input, second] = process.argv.slice(2);
  if (!command || !input) throw new Error("Usage: npm run lesson -- check|render|hash|accept lesson.json [slides.pptx|review.json]");
  const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
  const lesson = readLesson(json(input));
  const check = async () => {
    const { codeIssues } = await import("@/server/decks/release-gate");
    const problems = codeIssues({ slides: lesson.slides.map(slide => ({ ...slide, visual: undefined })) }, { ...(lesson.math ? { math: { format: "theory" as const } } : {}) } as Parameters<typeof codeIssues>[1]);
    const lost = lesson.facts.filter(fact => fact.slide > lesson.slides.length).map(fact => `Slide ${fact.slide}: a fact about a slide that is not there.`);
    return [...problems.map(p => `Slide ${p.slide} (${p.where}): ${p.problem} ${p.fix}`), ...lost];
  };
  const report = (problems: string[], ok: string) => {
    console.log(problems.length ? problems.join("\n") : ok);
    if (problems.length) process.exitCode = 1;
  };
  if (command === "hash") console.log(lessonHash(lesson));
  else if (command === "check") report(await check(), `OK: ${lesson.slides.length} slides, ${lessonHash(lesson)}`);
  else if (command === "accept") {
    if (!second) throw new Error("accept needs review.json");
    report([...await check(), ...reviewProblems(lesson, reviewSchema.parse(json(second)))], `ACCEPTED ${lessonHash(lesson)}`);
  } else if (command === "render") {
    if (!second) throw new Error("render needs the name of the .pptx");
    const { buildLessonPptx } = await import("@/server/decks/design");
    writeFileSync(second, await buildLessonPptx(lesson.title, { slides: lesson.slides }, [], { subject: lesson.subject }));
    console.log(`Saved ${second}`);
  } else throw new Error(`Unknown command: ${command}`);
}
main().catch(error => { console.error((error as Error).message); process.exit(1); });
