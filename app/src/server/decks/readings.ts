/**
 * D-158: a literature lesson reads the author's text in full. The analyst only marks where each
 * passage of the work starts and ends in the lesson material; the code copies the passage
 * verbatim (no model ever retypes, shortens or retells it), splits it into slides of a
 * comfortable length and keeps that narration untouched by the editor and the picture check.
 */
export interface ReadingAnchor { title: string; startsWith: string; endsWith: string; scene: string }
export interface Reading { title: string; scene: string; text: string }

/** Longest passage read on one deck (≈ 15 minutes of voice); longer text is a separate lesson. */
export const READING_MAX_CHARS = 14000;
/** Words of the author's text on one slide (≈ 30 seconds of voice; pedagogy review 2026-12-05). */
export const READING_SLIDE_WORDS = 75;
/** Slides a deck may hold once the readings are added. */
export const DECK_MAX_SLIDES_WITH_READINGS = 90;

const fold = (char: string) => /[’'ʼ`]/.test(char) ? "'" : /["«»„“”]/.test(char) ? "\"" : /[‐-―−]/.test(char) ? "-" : char.toLocaleLowerCase("uk");

/** The text with whitespace collapsed and quotes/dashes/case folded, plus where each kept character came from. */
function normalize(text: string) {
  let out = ""; const at: number[] = []; let space = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (/\s/.test(char)) { if (!space && out) { out += " "; at.push(i); } space = true; continue; }
    space = false; out += fold(char); at.push(i);
  }
  return { out, at };
}
const key = (text: string) => normalize(text.trim()).out;

/** Copies each marked passage out of the material, verbatim. Unknown, overlapping or oversized marks are dropped. */
export function extractReadings(material: string, anchors: readonly ReadingAnchor[]): Reading[] {
  const { out, at } = normalize(material);
  const found: (Reading & { from: number; to: number })[] = [];
  for (const anchor of anchors) {
    const start = key(anchor.startsWith), end = key(anchor.endsWith);
    if (start.length < 12 || end.length < 8) continue;
    const from = out.indexOf(start);
    if (from < 0) continue;
    const endAt = out.indexOf(end, from + Math.max(0, start.length - end.length));
    if (endAt < 0) continue;
    const to = endAt + end.length;
    const text = material.slice(at[from]!, at[to - 1]! + 1).trim();
    if (!text || text.length > READING_MAX_CHARS) continue;
    if (found.some(item => from < item.to && to > item.from)) continue;
    found.push({ title: anchor.title.trim().slice(0, 50) || "Читаємо твір", scene: anchor.scene.trim(), text, from, to });
  }
  return found.sort((a, b) => a.from - b.from).map(({ title, scene, text }) => ({ title, scene, text }));
}

/**
 * D-222 (Alex 2026-12-18): an adult course reads no verbatim passages. Its source is a how-to book,
 * often in English, and module 1 of the ChatGPT course read the English book aloud in the middle of a
 * Ukrainian narration. Any other deck keeps only passages written in the deck's own language.
 */
export function readingsForDeck(readings: readonly Reading[], course?: { audience?: "adult"; language?: "en" }): Reading[] {
  if (course?.audience === "adult") return [];
  const latin = (text: string) => (text.match(/[A-Za-z]/g) ?? []).length;
  const cyrillic = (text: string) => (text.match(/[А-Яа-яІіЇїЄєҐґ]/g) ?? []).length;
  return readings.filter(reading => course?.language === "en" ? latin(reading.text) >= cyrillic(reading.text) : cyrillic(reading.text) >= latin(reading.text));
}

/** Splits a passage at sentence ends into parts of about `words` words; a verse line or sentence is never cut. */
export function chunkReading(text: string, words = READING_SLIDE_WORDS): string[] {
  const sentences = text.replace(/\r/g, "").split(/(?<=[.!?…»"”])\s+|\n+/u).map(s => s.trim()).filter(Boolean);
  const parts: string[] = []; let current: string[] = []; let count = 0;
  for (const sentence of sentences) {
    const n = sentence.split(/\s+/).length;
    if (current.length && count + n > words) { parts.push(current.join(" ")); current = []; count = 0; }
    current.push(sentence); count += n;
  }
  if (current.length) parts.push(current.join(" "));
  return parts;
}

/** The part's longest sentence: usually the one with the most to picture, so each part gets its own scene. */
function vividSentence(part: string) {
  const sentences = part.split(/(?<=[.!?…])\s+/u).filter(Boolean);
  return [...sentences].sort((a, b) => b.length - a.length)[0]!.slice(0, 220);
}

export const readingMarker = (number: number) => `[[уривок ${number}]]`;
const MARKER = /\[\[\s*уривок\s+(\d+)\s*\]\]/iu;

export interface ScriptSlide { heading: string; takeaway: string; screen: string; narration: string }

/**
 * Puts every reading into the script: a teacher slide holding «[[уривок N]]» becomes the passage's
 * first part (its own lead-in kept before it) followed by its other parts; a passage the teacher did
 * not place goes right after the opening slide. Returns the slides and which of them are verbatim.
 */
export function placeReadings(slides: readonly ScriptSlide[], readings: readonly Reading[]): { slides: ScriptSlide[]; verbatim: boolean[] } {
  const used = new Set<number>(); const out: ScriptSlide[] = []; const verbatim: boolean[] = [];
  const expand = (slide: ScriptSlide, index: number, lead: string, after: string) => {
    const reading = readings[index]!; const parts = chunkReading(reading.text);
    parts.forEach((part, k) => {
      const last = k === parts.length - 1;
      out.push({
        heading: slide.heading, takeaway: slide.takeaway,
        screen: k === 0 ? slide.screen : `${reading.scene || slide.screen}. Момент твору: ${vividSentence(part)}`,
        narration: [k === 0 ? lead : "", part, last ? after : ""].filter(Boolean).join(" "),
      });
      verbatim.push(true);
    });
  };
  for (const slide of slides) {
    const match = slide.narration.match(MARKER);
    const index = match ? Number(match[1]) - 1 : -1;
    if (match && index >= 0 && index < readings.length && !used.has(index)) {
      used.add(index);
      const [lead = "", after = ""] = slide.narration.split(match[0]).map(part => part.trim());
      expand(slide, index, lead, after);
      continue;
    }
    // A repeated or unknown marker is dropped, never read aloud.
    out.push({ ...slide, narration: slide.narration.replace(new RegExp(MARKER.source, "giu"), "").replace(/\s{2,}/g, " ").trim() });
    verbatim.push(false);
  }
  const missing = readings.map((_, index) => index).filter(index => !used.has(index));
  if (missing.length) {
    const head = out.splice(0, 1), headFlags = verbatim.splice(0, 1);
    const rest = out.splice(0), restFlags = verbatim.splice(0);
    out.push(...head); verbatim.push(...headFlags);
    for (const index of missing) {
      const reading = readings[index]!;
      expand({ heading: reading.title, takeaway: reading.title, screen: reading.scene || reading.title, narration: "" }, index, "Тепер послухай уривок твору і зверни увагу, що відчувають герої.", "");
    }
    out.push(...rest); verbatim.push(...restFlags);
  }
  return { slides: out, verbatim };
}
