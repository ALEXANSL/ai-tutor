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

const NUMBERS: [RegExp, number][] = [
  [/^(двіст|двохсот)/u, 200], [/^(трист|трьохсот)/u, 300], [/^(чотирист|чотирьохсот)/u, 400], [/^(пятсот|пятисот)/u, 500], [/^(шістсот|шестисот)/u, 600],
  [/^(сімсот|семисот)/u, 700], [/^(вісімсот|восьмисот)/u, 800], [/^(девятсот|девятисот)/u, 900], [/^(сто|ста|сотий|сотого|сотому)$/u, 100],
  [/^одинадцят/u, 11], [/^дванадцят/u, 12], [/^тринадцят/u, 13], [/^чотирнадцят/u, 14], [/^пятнадцят/u, 15], [/^шістнадцят/u, 16], [/^сімнадцят/u, 17], [/^вісімнадцят/u, 18], [/^девятнадцят/u, 19],
  [/^двадцят/u, 20], [/^тридцят/u, 30], [/^сорок/u, 40], [/^(пятдесят|пятидесят)/u, 50], [/^(шістдесят|шестидесят)/u, 60], [/^(сімдесят|семидесят)/u, 70], [/^(вісімдесят|восьмидесят)/u, 80], [/^девяност/u, 90],
  [/^(десять|десят(и|ий|а|ого|ому|ої|ій|им|их))$/u, 10], [/^(один|одна|одне|одного|одному|однієї|перш(ий|а|е|ого|ому|ої|ій|им))$/u, 1], [/^(два|дві|двох|друг(ий|а|е|ого|ому|ої|ій|им))$/u, 2],
  [/^(три|трьох|трет(ій|я|є|ього|ьому|ьої|ім))$/u, 3], [/^(чотири|чотирьох|четверт(ий|а|е|ого|ому|ої|ій|им))$/u, 4], [/^(пять|пяти|пят(ий|а|е|ого|ому|ої|ій|им))$/u, 5],
  [/^(шість|шести|шост(ий|а|е|ого|ому|ої|ій|им))$/u, 6], [/^(сім|семи|сьом(ий|а|е|ого|ому|ої|ій|им))$/u, 7], [/^(вісім|восьми|восьм(ий|а|е|ого|ому|ої|ій|им))$/u, 8], [/^(девять|девяти|девят(ий|а|е|ого|ому|ої|ій|им))$/u, 9],
];
const numberOf = (word: string) => /^тисяч/u.test(word) ? 1000 : NUMBERS.find(([re]) => re.test(word))?.[1];

/** The listener writes «триста тридцять восьмий» as «338»: number words whose value it wrote in digits were
 * heard. A different number stays unheard, so a wrongly read date is still found. */
function numbersHeard(written: string[], heard: string[]) {
  const digits = heard.filter(w => /^\d+/u.test(w)).map(w => parseInt(w, 10)), ok = new Set<number>();
  let from = 0;
  for (let i = 0; i < written.length; i++) {
    let total = 0, part = 0, end = i, last = Infinity;
    for (; end < written.length; end++) {
      const n = numberOf(written[end]!);
      if (n === undefined) break;
      if (n === 1000) { if (total) break; total = (part || 1) * 1000; part = 0; last = Infinity; continue; }
      // «три, два» are two numbers, «тридцять два» is one.
      if (n >= last || (last < 20 && last !== Infinity)) break;
      part += n; last = n >= 100 ? 100 : n >= 20 ? 20 : n;
    }
    if (end === i) continue;
    // In the order of the text: dates swapped between two events are an error too.
    const at = digits.indexOf(total + part, from);
    if (at >= 0) { from = at + 1; for (let k = i; k < end; k++) ok.add(k); }
    i = end - 1;
  }
  return ok;
}

export function checkVoice(text: string, transcript: string, seconds: number): VoiceCheck {
  // A number may be heard as words: it proves nothing either way.
  const heard = norm(transcript), all = norm(text), asDigits = numbersHeard(all, heard);
  const written = all.map((w, i) => ({ w, digits: asDigits.has(i) })).filter(({ w }) => w.length >= 3 && !/\d/u.test(w));
  const found = written.filter(({ w, digits }) => digits || heard.some(h => same(w, h))).length;
  const words = written.length ? found / written.length : 1;
  const expected = text.replace(/\s+/g, " ").trim().length / CHARS_PER_SECOND;
  const problems: string[] = [];
  if (words < 0.85) problems.push(`почуто лише ${Math.round(words * 100)}% слів тексту`);
  if (heard.length > all.length * 1.25 + 4) problems.push("у записі зайві слова");
  if (seconds > expected * 1.5 + 2) problems.push(`запис задовгий: ${Math.round(seconds)} с замість ~${Math.round(expected)} с`);
  return { ok: problems.length === 0, words, seconds, expected, problems };
}
