import { z } from "zod";

/**
 * D-267 (Alex 2027-01-01: «якщо пишеться урок з якимось варіантами вибору, то нумерація присутня і вона
 * відповідна»): a question with answer options. Until now the options lived in free text: letters stood on
 * cards, in the voice only, or «Правильна відповідь Б» had no Б on the screen. The author now gives only
 * the texts and the number of the right one; the program sets the letters, draws the options and marks the answer.
 */
export const slideQuizSchema = z.object({
  /** The options without letters, in the order they are shown; empty when the slide has no such question. */
  options: z.array(z.string()),
  /** The number of the right option, from 1; 0 without options. */
  correct: z.number(),
  /** false: the question, nothing is given away. true: the same options with the right one marked. */
  reveal: z.boolean(),
});
export type SlideQuiz = z.infer<typeof slideQuizSchema>;
export const NO_QUIZ: SlideQuiz = { options: [], correct: 0, reveal: false };
export const QUIZ_MAX = 5;
/** An option longer than this does not fit its card at a readable size. */
export const QUIZ_OPTION_MAX = 110;

export const quizLetters = (english = false) => english ? "ABCDE" : "АБВГД";
/** The label in front of the option with this index: «Б)», «B.», «2)». «1 : 2» is a ratio, not a label. */
const lead = (index: number) => new RegExp(`^\\s*[(\\[]?(?:[${"АБВГД"[index] ?? ""}${"ABCDE"[index] ?? ""}]\\s*[)\\].:—–]|${index + 1}\\s*[)\\]])\\s*`, "u");

/** The options without the letters an author may have typed in front of them (only when all of them have one). */
export function cleanQuiz(quiz: SlideQuiz | null | undefined): SlideQuiz | undefined {
  const given = (quiz?.options ?? []).map(option => option.trim());
  if (given.filter(Boolean).length < 2) return undefined;
  const lettered = given.length <= QUIZ_MAX && given.every((option, i) => !option || lead(i).test(option));
  const right = given[Math.round(quiz!.correct) - 1];
  const correct = right ? given.filter(Boolean).indexOf(right) + 1 : 0;
  const options = given.map((option, i) => lettered ? option.replace(lead(i), "").trim() || option : option).filter(Boolean).slice(0, QUIZ_MAX);
  return { options, correct, reveal: !!quiz!.reveal };
}

interface QuizSlide { heading?: string; takeaway?: string; narration?: string; quiz?: SlideQuiz | null }
const same = (a: string, b: string) => a.toLowerCase().replace(/[\s.!?;,]+/gu, " ").trim() === b.toLowerCase().replace(/[\s.!?;,]+/gu, " ").trim();
/** The question an answer slide belongs to: the nearest one before it. */
function questionOf(slides: readonly QuizSlide[], index: number) {
  for (let i = index - 1; i >= Math.max(0, index - 4); i--) { const quiz = slides[i]?.quiz; if (quiz?.options.length && !quiz.reveal) return { at: i, quiz }; }
  return undefined;
}

// «Правильна відповідь — Б», «Так, це варіант А», «Відповідь: В», "The right answer is B".
const SAID = /((?:правильн\p{L}*|вірн\p{L}*|найкращ\p{L}*)\s*(?:[—–:-]\s*)?(?:(?:відповідь|варіант|літера)\s*)?(?:[—–:-]\s*)?(?:це\s+)?(?:(?:варіант|літера)\s+)?[«"]?|(?:^|[.!?…]\s*)(?:так|відповідь)\s*[,—–:!-]+\s*(?:це\s+)?(?:варіант\s+|літера\s+)?[«"]?)([АБВГД])(?![\p{L}’'])/giu;
const SAID_EN = /((?:right|correct|best)\s+(?:answer|option|choice)\s*(?:is|[—–:-])?\s*(?:option\s+)?["“]?|(?:^|[.!?…]\s*)(?:yes|answer)\s*[,—–:!-]+\s*(?:option\s+)?["“]?)([A-E])(?![\p{L}’'])/gu;
/** The letter of the right answer in the words of an answer slide is always the one on the screen. */
function rightLetter(text: string, letter: string, english: boolean) {
  return text.replace(english ? SAID_EN : SAID, (whole, lead: string, said: string) => said === said.toUpperCase() && said !== letter ? `${lead}${letter}` : whole);
}

/**
 * Makes each question and its answer one: the answer slide shows the same options in the same order as the
 * question, the right one keeps its text wherever it stood, and its letter is corrected in the words.
 */
export function settleQuizzes<S extends QuizSlide>(slides: readonly S[], english = false): S[] {
  const out = slides.map(slide => {
    const quiz = cleanQuiz(slide.quiz);
    return quiz ? { ...slide, quiz } : slide.quiz ? { ...slide, quiz: undefined } : slide;
  });
  out.forEach((slide, i) => {
    if (!slide.quiz?.reveal) return;
    const asked = questionOf(out, i)?.quiz;
    let quiz: SlideQuiz = slide.quiz;
    if (asked && asked.options.length === quiz.options.length && quiz.options.every(option => asked.options.some(o => same(o, option)))) {
      const right = quiz.options[quiz.correct - 1];
      quiz = { ...quiz, options: asked.options, correct: right ? asked.options.findIndex(o => same(o, right)) + 1 : quiz.correct };
    }
    const letter = quizLetters(english)[quiz.correct - 1];
    const fixed = (text: string | undefined) => text && letter ? rightLetter(text, letter, english) : text;
    out[i] = { ...slide, quiz, heading: fixed(slide.heading), takeaway: fixed(slide.takeaway), narration: fixed(slide.narration) };
  });
  return out;
}

/** «варіант Б», «варіанти А і Б», «відповідь В»: letters the voice or the heading names. */
const NAMED = /(?<!\p{L})(?:[Вв]аріант(?:и|а|у|ів|ах|ом)?|[Вв]ідповід(?:ь|і|ей))\s*(?:[—–:-]\s*)?[«"]?([АБВГД])(?![\p{L}’'])(?:\s*(?:,|і|й|та|чи|або)\s*([АБВГД])(?![\p{L}’']))*/gu;
const NAMED_EN = /\b(?:[Oo]ptions?|[Aa]nswers?|[Cc]hoices?)\s*(?:is\s+|[—–:-]\s*)?["“]?([A-E])(?![\p{L}’'])(?:\s*(?:,|and|or)\s*([A-E])(?![\p{L}’']))*/gu;
export function namedLetters(text: string, english = false): string[] {
  return [...new Set([...text.matchAll(english ? NAMED_EN : NAMED)].flatMap(found => [...found[0].matchAll(english ? /(?<![\p{L}])[A-E](?![\p{L}’'])/gu : /(?<!\p{L})[АБВГД](?![\p{L}’'])/gu)].map(letter => letter[0])))];
}

interface ShownSlide extends QuizSlide { example?: { source?: string; result?: string } | null; diagram?: { items?: { title?: string; note?: string }[] } | null; board?: { note?: string; tex?: string }[]; sketch?: { labels?: { text?: string }[] } | null }
const onScreen = (slide: ShownSlide | undefined) => !slide ? "" : [slide.heading, slide.takeaway, slide.example?.source, slide.example?.result,
  ...(slide.diagram?.items ?? []).flatMap(item => [item.title, item.note]), ...(slide.board ?? []).flatMap(line => [line.note, line.tex]), ...(slide.sketch?.labels ?? []).map(label => label.text)].filter(Boolean).join("\n");
/** A letter that labels an option on the screen: «А)», «А —», or a card whose title is just «А». */
const labelled = (text: string, letter: string) => new RegExp(`(?:^|[\\s(«;:.?!])${letter}\\s*(?:[).:~—–]|$)`, "mu").test(text);

export interface QuizFix { slide: number; problem: string; fix: string }
const HOW = "Дай варіанти в quiz: options — лише тексти без літер, correct — номер правильного, reveal = false на слайді із запитанням і true на наступному, де дається відповідь. Літери поставить програма.";

/** What the program cannot put right by itself. `slides` must be settled; `complete` is false for a part of a lesson. */
export function quizFixes(slides: readonly unknown[], english = false, complete = true): QuizFix[] {
  const list = slides as readonly ShownSlide[], letters = quizLetters(english);
  return list.flatMap((slide, i): QuizFix[] => {
    const one = (problem: string, fix: string) => [{ slide: i + 1, problem, fix }];
    const quiz = slide?.quiz?.options.length ? slide.quiz : undefined;
    const named = namedLetters([slide?.heading, slide?.takeaway, slide?.narration].filter(Boolean).join("\n"), english);
    if (quiz) {
      if (!(quiz.correct >= 1 && quiz.correct <= quiz.options.length)) return one(`Серед варіантів не позначено правильний (correct = ${quiz.correct}).`, `Постав correct — номер правильного варіанта від 1 до ${quiz.options.length}.`);
      const twin = quiz.options.findIndex((option, n) => quiz.options.findIndex(o => same(o, option)) !== n);
      if (twin >= 0) return one(`Варіант «${quiz.options[twin]}» повторюється.`, "Зроби всі варіанти різними; правильний лише один.");
      if (slide.board?.length || slide.diagram?.items?.length || (slide.example?.source ?? "").trim()) return one("На слайді з варіантами місце лише для малюнка: дошка, схема чи приклад поруч не вміщуються.", "Перенеси дошку, схему або приклад на окремий сусідній слайд, а тут залиш варіанти й, за потреби, картинку чи рисунок.");
      const long = quiz.options.find(option => option.length > QUIZ_OPTION_MAX);
      if (long) return one(`Варіант «${long.slice(0, 50)}…» завдовгий для картки.`, `Скороти кожен варіант до ${QUIZ_OPTION_MAX} символів, суть залиш.`);
      const extra = named.filter(letter => letters.indexOf(letter) >= quiz.options.length);
      if (extra.length) return one(`Названо варіант ${extra.join(", ")}, а на слайді варіантів лише ${quiz.options.length}.`, "Називай лише ті варіанти, які є на екрані.");
      if (quiz.reveal) {
        const asked = questionOf(list, i);
        if (asked) {
          const right = quiz.options[quiz.correct - 1]!, before = asked.quiz.options[asked.quiz.correct - 1];
          if (!before || !same(right, before)) return one(`У запитанні (слайд ${asked.at + 1}) правильним позначено «${before ?? "—"}», а у відповіді «${right}».`, "Розв’яжи завдання ще раз і постав той самий правильний варіант на обох слайдах; варіанти мають бути однакові.");
          if (asked.quiz.options.length !== quiz.options.length || quiz.options.some(option => !asked.quiz.options.some(o => same(o, option)))) return one(`Варіанти у відповіді інші, ніж у запитанні (слайд ${asked.at + 1}): там «${asked.quiz.options.join("», «")}».`, "Повтори на слайді-відповіді ті самі варіанти, що в запитанні, і поясни саме їх.");
        } else if (complete) return one("Слайд показує відповідь, але запитання з варіантами перед ним немає.", "Постав reveal = false на слайді із запитанням або прибери quiz.");
      } else if (complete && !list.slice(i + 1, i + 4).some(next => next?.quiz?.reveal)) return one("Запитання з варіантами лишилося без слайда з відповіддю.", "На наступному слайді повтори той самий quiz із reveal = true і поясни, чому ця відповідь правильна.");
      return [];
    }
    if (!named.length) return [];
    // The letters may stand on the question's slide just before this one.
    const near = [slide, list[i - 1], list[i - 2]];
    if (near.some(s => s?.quiz?.options.length)) return [];
    const seen = near.map(onScreen).join("\n"), missing = named.filter(letter => !labelled(seen, letter));
    return missing.length ? one(`Названо варіант ${missing.join(", ")}, але на екрані такого варіанта немає.`, HOW) : [];
  });
}
