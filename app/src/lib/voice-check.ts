/**
 * Alex 2026-12-07 («помилки озвучки, величезні паузи»): the recorded voice of a slide is heard
 * back (speech-to-text) and compared with the text it had to read. Pure and unit-tested.
 * - words: share of the text's words the listener heard (a skipped, garbled or invented phrase lowers it);
 * - extra: the listener heard many more words than written (the voice made something up or repeated);
 * - pace: far more seconds than the text needs (long silences or a dragged voice).
 */
export interface VoiceCheck { ok: boolean; words: number; seconds: number; expected: number; problems: string[] }

/** About this many characters a second in a calm Ukrainian narration. */
const CHARS_PER_SECOND = 13;

const norm = (text: string) => text.toLowerCase().replace(/[’ʼ`']/g, "").replace(/ґ/g, "г").replace(/ё/g, "е")
  .match(/[\p{L}\d]+/gu) ?? [];

/** Same word if equal or sharing a 5-letter stem ("Сонячна" heard as "сонячну"). */
const same = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));

export function checkVoice(text: string, transcript: string, seconds: number): VoiceCheck {
  // A number may be heard as words: it proves nothing either way.
  const written = norm(text).filter(w => w.length >= 3 && !/\d/u.test(w));
  const heard = norm(transcript);
  const found = written.filter(w => heard.some(h => same(w, h))).length;
  const words = written.length ? found / written.length : 1;
  const expected = text.replace(/\s+/g, " ").trim().length / CHARS_PER_SECOND;
  const problems: string[] = [];
  if (words < 0.85) problems.push(`почуто лише ${Math.round(words * 100)}% слів тексту`);
  if (heard.length > norm(text).length * 1.25 + 4) problems.push("у записі зайві слова");
  if (seconds > expected * 1.5 + 2) problems.push(`запис задовгий: ${Math.round(seconds)} с замість ~${Math.round(expected)} с`);
  return { ok: problems.length === 0, words, seconds, expected, problems };
}
