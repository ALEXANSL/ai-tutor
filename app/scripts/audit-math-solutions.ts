// Offline only. Input is one exported NarratedDeck payload or an array on stdin.
// Emit positions, never identifiers, text, formulas or file paths.
import { readFileSync } from "node:fs";
import type { NarratedDeck } from "../src/lib/narrated-deck";
import { solutionFixes } from "../src/server/decks/math/solution-check";
import { checkAnswers } from "../src/server/decks/math/check-answers";

function audit(deck: NarratedDeck, index: number) {
  const record = index + 1;
  const math = deck?.generated?.math;
  // A maths lesson made before D-159, or changed to a general deck: its solutions have no board at all.
  if (!math) return { record, status: "no-math-format" };
  if (!["theory", "summary", "problems"].includes(math.format)) return { record, status: "unknown-format" };
  const slides = deck.generated?.plan?.slides;
  if (!Array.isArray(slides) || !slides.length) return { record, status: "no-plan" };
  const structural = solutionFixes(slides, math).map(f => f.slide);
  const arithmetic = checkAnswers(slides).map(f => f.slide);
  const status = structural.length || arithmetic.length ? "review-plan" : "check-render-and-audio";
  return { record, status, structural, arithmetic };
}

try {
  const data = JSON.parse(readFileSync(0, "utf8"));
  const report = (Array.isArray(data) ? data : [data]).map(audit);
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} catch {
  process.stderr.write("Invalid input. Expected a deck payload or an array of payloads.\n");
  process.exitCode = 1;
}
