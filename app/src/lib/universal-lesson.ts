import type { NarratedDeck } from "./narrated-deck";
import { coverNarration } from "./deck-opening";
/**
 * D-173 (Alex 2026-12-08): lessons are universal. A lesson is watched on YouTube in any order and
 * by children with other textbooks, so no lesson numbers ("Урок 1."), textbook paragraphs (§ 12,
 * «параграф 12») or page references («с. 23», «сторінки 68–69») appear on the slides, in the voice
 * or on the channel. Inside the app the lesson stays linked to its subject and school lesson.
 * Pure text rules, unit-tested.
 */
const NUM = String.raw`№?\s*\d+[a-zа-яієї]?(?:\s*[,–—-]\s*\d+)*`;
const PARAGRAPH = String.raw`(?:§+|(?<!\p{L})параграф\p{L}*)\s*${NUM}`;
const PAGE = String.raw`(?<!\p{L})(?:с|ст|стор)\.\s*${NUM}|(?<!\p{L})сторінк\p{L}*\s*${NUM}`;
const LESSON = String.raw`(?<!\p{L})урок\p{L}*\s*№?\s*\d+[a-zа-я]?`;
const LABEL = new RegExp(`${PARAGRAPH}|${PAGE}`, "giu");
const BRACKETED = new RegExp(String.raw`\(\s*(?:${PARAGRAPH}|${PAGE})(?:\s*[,;]\s*(?:${PARAGRAPH}|${PAGE}))*\s*\)`, "giu");
const LEADING_LESSON = new RegExp(String.raw`^\s*${LESSON}\s*[.:,\-–—)]*\s*`, "iu");
const MENTION = new RegExp(`${PARAGRAPH}|${PAGE}|${LESSON}`, "iu");
/** "Тема + як виконати домашнє завдання …": the homework is a block inside the lesson, not its topic (D-172). */
const HOMEWORK_TAIL = /\s*(?:\+|&|[,;]|\s(?:та|і|й))\s+[^+&]*?домашн\p{L}*\s+завдан.*$/iu;
/** "Інструктаж з БЖД. Блог. Відеоблог" (Alex 2026-12-21): the school's safety briefing is a diary
 * label of that day, not the lesson's topic, so it never goes into the title or the title slide. */
const BRIEFING = String.raw`(?:(?:первинн|повторн|вступн|цільов|позапланов)\p{L}*\s+)?інструктаж\p{L}*\s+(?:з|із|зі)\s+(?:БЖД|ТБ|ОП|безпек\p{L}*\s+життєдіяльності|охорон\p{L}*\s+праці|технік\p{L}*\s+безпеки|правил\p{L}*\s+(?:техніки\s+)?безпек\p{L}*)(?:\s+(?:в|у|на)\s+(?:(?!\s(?:та|і|й)\s)[^.:;,()]){1,40}?)?`;
const LEADING_BRIEFING = new RegExp(String.raw`^\s*${BRIEFING}\s*(?:[.:;,+&–—-]+\s*|\s+(?:та|і|й)\s+)`, "iu");
const TRAILING_BRIEFING = new RegExp(String.raw`\s*(?:[.:;,+&–—-]+|\s(?:та|і|й))\s*${BRIEFING}\s*[.]?\s*$`, "iu");

function tidy(text: string) {
  return text.replace(/[ \t]{2,}/g, " ").replace(/\s+([.,:;!?…»)])/g, "$1").replace(/([«(])\s+/g, "$1")
    .replace(/(^|[\s«(])[.,:;]+\s*/g, "$1").replace(/[,:;–—-]\s*([.!?…]|$)/g, "$1").replace(/\(\s*\)/g, "").replace(/[ \t]{2,}/g, " ").trim();
}

/** A lesson or deck title without "Урок N.", § and page labels; first letter capitalised. */
export function universalTitle(title: string) {
  const lesson = title.replace(LEADING_LESSON, "");
  const unbriefed = lesson.replace(LEADING_BRIEFING, "").replace(TRAILING_BRIEFING, "");
  const bare = unbriefed.trim().length >= 4 ? unbriefed : lesson;
  const topic = bare.replace(HOMEWORK_TAIL, "");
  const text = universalText(topic.trim().length >= 8 ? topic : bare);
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : title.trim();
}

/** On-screen text (heading, takeaway, caption, diagram card) without lesson, § and page labels. */
export function universalText(text: string) {
  if (!MENTION.test(text)) return text.trim();
  return tidy(text.replace(LEADING_LESSON, "").replace(BRACKETED, " ").replace(LABEL, " "));
}

/** Narration: a sentence that points to a paragraph, a page or a numbered lesson is dropped (it
 * would make no sense on YouTube); if nothing else is left, the labels are cut out instead. */
export function universalNarration(narration: string) {
  const text = narration.trim();
  if (!MENTION.test(text)) return text;
  const sentences = text.match(/[^.!?…]+(?:[.!?…]+|$)/gu) ?? [text];
  const kept = sentences.filter(s => !MENTION.test(s));
  return kept.length ? tidy(kept.join("")) : universalText(text);
}

/** True when the text still carries a lesson number, a paragraph or a page reference. */
export function hasSchoolLabels(text: string) { return MENTION.test(text); }

/** The patch that makes an already prepared lesson universal (D-173), or null when it already is.
 * Titles of uploaded PowerPoints change only in the app. A generated lesson gets clean slide texts;
 * the slides whose voice text changed (the title slide says the lesson's title) are voiced again,
 * the rest keep their audio, and the files and the video are rebuilt for free (layout only). */
export function universalDeckPatch(deck: NarratedDeck): Partial<NarratedDeck> | null {
  if (deck.digest || deck.state !== "ready") return null;
  const title = universalTitle(deck.title.replace(/_+/g, " ").replace(/\s+/g, " "));
  const plan = deck.generated?.plan;
  if (!plan || !deck.generated || plan.slides.length !== deck.slides.length) return title !== deck.title ? { title } : null;
  const labelled = plan.slides.some(s => !s.cover && !s.outro && [s.heading, s.takeaway, s.caption, s.reading ? "" : s.narration, ...(s.diagram?.items ?? []).flatMap(i => [i.title, i.note])].some(hasSchoolLabels));
  if (title === deck.title && !labelled) return null;
  const slides = plan.slides.map(s => s.cover
    ? (title === deck.title ? s : { ...s, heading: title, narration: coverNarration(title, s.promise) })
    : { ...s, heading: universalText(s.heading), takeaway: universalText(s.takeaway), caption: universalText(s.caption),
      narration: s.reading ? s.narration : universalNarration(s.narration),
      ...(s.diagram ? { diagram: { ...s.diagram, items: s.diagram.items.map(i => ({ title: universalText(i.title), note: universalText(i.note) })) } } : {}) });
  return {
    title, state: "processing", error: "", retry: null,
    slides: deck.slides.map((s, i) => slides[i]!.narration !== s.narration ? { ...s, narration: slides[i]!.narration, ready: false } : s),
    generated: { ...deck.generated, plan: { ...plan, slides }, pptxReady: false, layoutOnly: true, layoutChecked: undefined },
  };
}
