import type { MathDeckInfo } from "@/lib/narrated-deck";
import type { MathDraftSlide } from "./visual-check";

export function cleanBoard(board: { note: string; tex: string }[] | undefined) {
  return (board ?? []).map(l => ({ note: l.note.trim().slice(0, 140), tex: l.tex.trim().replace(/^\$+|\$+$/gu, "").trim().slice(0, 220) })).filter(l => l.note || l.tex).slice(-6);
}

const RELATION = /[=<>≤≥≈≠⊥∥∈]|\\(?:leq?|geq?|neq?|approx|Rightarrow|vdots|parallel|perp|in|notin|cong|sim)(?![A-Za-z])/u;
const EXAMPLE = /приклад|задач/iu;
/** A calculation with numbers on both sides (40 : 4 = 10), unlike a bare rule (d = 2r, S = πr²). */
const numeric = (text: string) => text.replace(/\^(?:\{[^}]*\}|\d)|²|³/gu, "")
  .split(/[=<>≤≥≈≠]|\\(?:leq?|geq?|neq?|approx)(?![A-Za-z])/u).filter(side => /\d/u.test(side)).length > 1;
const ORDINALS = ["перша", "друга", "третя", "четверта", "п[’'ʼ]ята", "шоста", "сьома", "восьма"].map(w => new RegExp(`(?<!\\p{L})${w}\\s+задача`, "iu"));
/** «Задача 2», «Задача № 131» or «Друга задача». */
function problemId(heading: string) {
  const number = heading.match(/задач[аі]\s*(?:№\s*)?(\d+(?:\.\d+)?)/iu)?.[1];
  const ordinal = ORDINALS.findIndex(w => w.test(heading));
  return number ?? (ordinal < 0 ? undefined : String(ordinal + 1));
}

// A correct equality check is vacuously true when an edit drops every calculation.
// Inspect rendered board rows, not screen (the latter is only a planning field).
export function solutionFixes(slides: MathDraftSlide[], math: MathDeckInfo) {
  const fixes: { slide: number; problem: string; fix: string }[] = [];
  const flag = (i: number, reason: string) => fixes.push({
    slide: i + 1, problem: "Неповне розв’язання. " + reason,
    fix: "Поверни на дошку дії з поясненням, перевірку і підпис «Відповідь:» з результатом. Узгодь числа з умовою та озвученням.",
  });
  const actions = (s: MathDraftSlide) => cleanBoard(s.board).filter(row =>
    !/^(?:дано|знайти|відповідь)\s*[:.]/iu.test(row.note) && !/\\(?:x?cancel|bcancel)\b/u.test(row.tex));
  // A construction or a proof has no equality: a numbered step with words is an action too.
  const worked = (s: MathDraftSlide) => actions(s).some(row =>
    RELATION.test(row.tex + " " + row.note) || /^\d{1,2}\)\s*\p{L}/u.test(row.note));
  if (math.format !== "problems") {
    if (!slides.some(s => actions(s).some(row => numeric(row.tex) || numeric(row.note)) || (EXAMPLE.test(s.heading ?? "") && actions(s).length > 1))) flag(Math.max(0, slides.findIndex(s => /приклад/iu.test(s.heading ?? ""))), "Немає розібраного прикладу на дошці.");
    return fixes;
  }
  const hasAnswer = (s: MathDraftSlide) => {
    const rows = cleanBoard(s.board).map(row => (row.note + " " + row.tex.replace(/\\(?:text|mathrm|textbf)\{([^}]*)\}/gu, "$1")).trim());
    // «Відповідь 12», or «Отже, відповідь: 12» inside a line; the result may stand on the next line.
    const answer = /(?:^\s*відповідь\s*[:.\-—]?|(?<!\p{L})відповідь\s*[:—])\s*(?=[\p{L}\d\\(+−-])/iu;
    return [s.heading ?? "", rows.join(" "), ...rows].some(value => answer.test(value)) ||
      (/^\s*відповідь\s*[:.]?\s*$/iu.test(s.heading ?? "") && rows.length > 0);
  };
  const starts: number[] = [];
  const ids = new Set<string>();
  slides.forEach((s, i) => {
    const id = problemId(s.heading ?? "");
    if (id && !ids.has(id)) { starts.push(i); ids.add(id); }
  });
  const expected = math.problems?.length || 1;
  if (starts.length < expected) {
    flag(Math.max(0, slides.length - 1), `Знайдено розборів: ${starts.length} з ${expected}. Перевір заголовки «Задача 1», «Задача 2» та пропущені задачі.`);
  }
  starts.forEach((start, index) => {
    const block = slides.slice(start, starts[index + 1]);
    const steps = new Set(block.flatMap(s => cleanBoard(s.board).flatMap(row => {
      const n = row.note.match(/^(\d{1,2})\)/u)?.[1];
      return n ? [Number(n)] : [];
    })));
    const gap = Array.from({ length: Math.max(0, ...steps) }, (_, i) => i + 1).find(n => !steps.has(n));
    if (gap) flag(start, "Задача " + (index + 1) + " без кроку " + gap + ".");
    if (!block.some(worked)) flag(start, `Задача ${index + 1} без обчислень.`);
    else if (!block.some(hasAnswer)) {
      // The editor rewrites only the flagged slide (D-253), and an answer belongs on the last one.
      flag(start + block.length - 1, `Задача ${index + 1} без видимої відповіді.`);
    }
  });
  return fixes;
}
