/**
 * D-223 (Alex 2026-12-18): a «Ситуація» or quiz example lists answer options «А) … Б) … В) …» in one
 * line of text. The slide draws them as separate option cards, so the options are found here.
 */
export interface ChoiceOption { letter: string; text: string }
export interface Choices { stem: string; options: ChoiceOption[] }

const SERIES = ["АБВГДЕ", "ABCDEF", "123456"];
const MARK = /(^|[\s.:;!?…»"”])([А-ЕA-F1-6])\)\s+/gu;

/** The stem and options when the text holds at least two options in order (А, Б, В… / A, B, C… / 1, 2, 3…). */
export function splitChoices(source: string): Choices | null {
  const marks = [...source.matchAll(MARK)].map(m => ({ letter: m[2]!, at: m.index! + m[1]!.length, body: m.index! + m[0]!.length }));
  for (const series of SERIES) {
    const picked: typeof marks = [];
    for (const mark of marks) if (mark.letter === series[picked.length]) picked.push(mark);
    if (picked.length < 2) continue;
    const options = picked.map((mark, i) => ({ letter: mark.letter, text: source.slice(mark.body, picked[i + 1]?.at ?? source.length).trim().replace(/\s+/g, " ") }));
    if (options.some(option => !option.text)) continue;
    return { stem: source.slice(0, picked[0]!.at).trim().replace(/\s+/g, " "), options };
  }
  return null;
}
