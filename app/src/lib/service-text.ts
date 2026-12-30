/**
 * D-265: the lesson material keeps two copies of a block: what is on the screen and what the voice
 * says, each under its own label, below a heading like «Твір. Автор. Твір — сторінка 162». Passages
 * copied verbatim from it (D-158) carried those labels and the second copy into the voice of four
 * public lessons («Текст озвучення: …» read aloud). Pure rules, unit-tested.
 */
const SCREEN = /^[ \t]*Текст на екрані:[ \t]*$/mu;
const VOICE = /\n*[ \t]*Текст озвучення:[ \t]*\n?/u;
/** A heading line of the textbook reader: «Сапієнси. Володимир Арєнєв. Сапієнси — сторінка 162». */
const PAGE_LINE = /^[^\n]{0,200}\s[—–-]\s*сторінк[аи]\s*\d+[^\n]{0,20}$/gmu;
const LABEL = /(?:Текст (?:на екрані|озвучення)|Текст для озвучення)\s*:/u;

export const hasServiceText = (text: string) => LABEL.test(text) || /[—–-]\s*сторінк[аи]\s*\d+/u.test(text);

const letters = (text: string) => text.toLocaleLowerCase("uk").replace(/[^\p{L}\p{N}]+/gu, "");

/** Where the spoken copy of `display` ends inside `rest`: after the same closing words, else at the end. */
function copyEnd(display: string, rest: string) {
  const tail = letters(display).slice(-24);
  if (tail.length < 12) return rest.length;
  let seen = "";
  for (let i = 0; i < rest.length; i++) {
    seen += letters(rest[i]!);
    if (seen.endsWith(tail)) return i + 1 + (/^[.!?…»"”)]*/u.exec(rest.slice(i + 1))?.[0].length ?? 0);
  }
  return rest.length;
}

/** The material with one copy of every block and without the labels, for verbatim passages. */
export function readableMaterial(material: string): string {
  if (!LABEL.test(material)) return material;
  const [head = "", ...blocks] = material.split(new RegExp(SCREEN.source, "gmu"));
  const cleaned = blocks.map((block, index) => {
    const at = VOICE.exec(block);
    if (!at) return block;
    const display = block.slice(0, at.index), rest = block.slice(at.index + at[0].length);
    // The last line before the next label is the next block's heading and stays outside the copy.
    const next = index < blocks.length - 1 ? /\n[^\n]*\s*$/u.exec(rest)?.[0] ?? "" : "";
    const body = rest.slice(0, rest.length - next.length);
    return `${display}\n\n${body.slice(copyEnd(display, body)).trim()}${next}`;
  });
  return [head, ...cleaned].join("\n").replace(PAGE_LINE, "").replace(new RegExp(LABEL.source, "gu"), "").replace(/\n{3,}/g, "\n\n").trim();
}

const sentencesOf = (text: string) => text.split(/(?<=[.!?…»"”])\s+|\n+/u).map(s => s.trim()).filter(Boolean);

interface ReadingSlide { narration: string; reading?: boolean }

/** Removes the labels, page headings and the second copy from the reading slides of a saved plan.
 * A slide that only repeated an earlier one disappears. Plans without the labels stay as they are. */
export function cleanReadingSlides<T extends ReadingSlide>(slides: T[]): T[] {
  if (!slides.some(s => s.reading && LABEL.test(s.narration))) return slides;
  const said = new Set<string>();
  return slides.flatMap(slide => {
    if (!slide.reading) return [slide];
    const text = slide.narration.replace(new RegExp(`(?:[^.!?…\\n]{1,80}\\.\\s+){0,2}[^.!?…\\n]{1,80}\\s[—–-]\\s*сторінк[аи]\\s*\\d+`, "gu"), " ").replace(new RegExp(LABEL.source, "gu"), " ");
    const kept = sentencesOf(text).filter(sentence => {
      const key = letters(sentence);
      if (!key) return false;
      if (key.length >= 20 && said.has(key)) return false;
      said.add(key);
      return true;
    });
    return kept.length ? [{ ...slide, narration: kept.join(" ") }] : [];
  });
}

/** An edit of the author's text is allowed only as a cut: every sentence left must be the author's. */
export function onlyCuts(original: string, edited: string) {
  const own = letters(original);
  const kept = sentencesOf(edited);
  return kept.length > 0 && letters(edited).length < own.length && kept.every(sentence => own.includes(letters(sentence)));
}
