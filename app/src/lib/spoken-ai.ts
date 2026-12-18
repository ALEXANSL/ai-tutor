/**
 * D-229 (Alex 2026-12-18, rule since PR #365): the voice says «штучний інтелект», never the letters
 * «ШІ». The slide and its written narration keep «ШІ»; only the text sent to the voice is expanded.
 * Ukrainian needs the right case, so the word before «ШІ» picks it (a small, tested heuristic).
 */

const L = "А-ЩЬЮЯЄІЇҐа-щьюяєіїґA-Za-z'’";
const NOM = "штучний інтелект";
const GEN = "штучного інтелекту";
const DAT = "штучному інтелекту";
const INS = "штучним інтелектом";
const LOC = "штучному інтелекті";

/** Words after which «ШІ» is the subject or a direct object («що ШІ…», «змусити ШІ»). */
const NOMINATIVE_BEFORE = /^(і|й|та|а|але|що|як|коли|бо|якщо|ніж|чи|ось|це|тому|хоча|поки|адже|або|ваш|ваша|наш|цей|сам|кожен|будь-який|такий|сучасний|бачить|про|на|через|за|у|в)$/;
const INSTRUMENTAL_BEFORE = /^(з|із|зі|зо|над|під|перед|між|поміж|разом)$/;
const GENITIVE_BEFORE = /^(до|від|для|без|біля|після|щодо|замість|серед|крім|окрім|навколо|проти|коло|допомогою|виглядом|ім'ям|ім’ям)$/;
const LOCATIVE_BEFORE = /^(при)$/;
/** Verbs whose «ШІ» is the receiver: «дайте ШІ завдання», «поясніть ШІ». */
const DATIVE_VERB = /^(дай|дайте|дати|скажи|скажіть|сказати|поясни|поясніть|пояснити|напиши|напишіть|написати|пишіть|надішли|надішліть|покажи|покажіть|показати|доручи|доручіть|постав|поставте|поставити|став|ставте|ставити|задай|задайте|задати|передай|передайте|передати|повідом|повідомте|дозволь|дозвольте|допоможи|допоможіть|довіряйте|довіряти|довіряєте|допомагає|допомагати|підкажи|підкажіть|давайте|давати|даєте|надайте|надати|відповідайте|відповісти|відповідати|кажіть|кажете|пишете|опишіть|описати|розкажіть|розказати)$/i;
/** Verb endings: «ШІ» after them is a direct object (accusative = «штучний інтелект»). */
const VERB_END = /(ти|тися|те|ть|ться|єте|ємо|ете|емо|аєте|уйте|іть|йте|ив|ла|ли|ло|ити|ати|яти|іте)$/;

/** The case for «ШІ» from the one or two words before it. */
function form(before: string, start: boolean) {
  const words = before.toLowerCase().match(new RegExp(`[${L}-]+`, "g")) ?? [];
  const last = words[words.length - 1] ?? "";
  const prev = words[words.length - 2] ?? "";
  if (start || !last) return NOM;
  if (INSTRUMENTAL_BEFORE.test(last)) return INS;
  if (GENITIVE_BEFORE.test(last)) return GEN;
  if (LOCATIVE_BEFORE.test(last)) return LOC;
  // «в ШІ» / «у ШІ»: after a verb it is «в штучний інтелект» (вводити в ШІ), else «у штучного інтелекту є…».
  if (last === "в" || last === "у") return VERB_END.test(prev) ? NOM : GEN;
  if (DATIVE_VERB.test(last)) return DAT;
  if (NOMINATIVE_BEFORE.test(last)) return NOM;
  if (VERB_END.test(last)) return NOM;
  // After a noun: «відповіді ШІ», «пам'яттю ШІ» — the genitive.
  return GEN;
}

/** «ШІ-помічник» → «помічник зі штучним інтелектом»; standalone «ШІ» → the right case of «штучний інтелект». */
export function spokenAi(text: string) {
  let out = text.replace(new RegExp(`(^|[^${L}])ШІ[-‑–]([${L}]+)`, "g"), (_m, lead: string, word: string) => `${lead}${word} зі штучним інтелектом`);
  out = out.replace(new RegExp(`(^|[^${L}])ШІ(?![${L}])`, "g"), (match, lead: string, offset: number) => {
    const before = out.slice(0, offset + lead.length);
    const trimmed = before.replace(/[\s«"„(]+$/, "");
    const start = trimmed === "" || /[.!?…:]$/.test(trimmed);
    const words = form(before, start);
    return `${lead}${start ? words[0]!.toUpperCase() + words.slice(1) : words}`;
  });
  // Euphony: «з штучним» → «зі штучним».
  return out.replace(new RegExp(`(^|[^${L}])([Зз])і? штучним`, "g"), "$1$2і штучним");
}
