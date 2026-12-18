/**
 * D-147: the text the voice actually reads. The slide keeps the written narration (the child
 * also sees it as "Текст пояснення"); the voice gets the same words written for the ear, because
 * a multilingual voice stumbles on Latin abbreviations, file names and brand names inside
 * Ukrainian sentences ("кіт.jpg", "MP4", "USB", "БЖД") and often guesses a wrong reading.
 * Pure and unit-tested; nothing is invented, only spelled the way a Ukrainian teacher says it.
 */

import { spokenAi } from "@/lib/spoken-ai";

/** How a Ukrainian teacher says these words. Keys are matched as whole words, case-insensitive. */
export const SPOKEN: Record<string, string> = {
  mp3: "ем-пе-три", mp4: "ем-пе-чотири", jpg: "джейпег", jpeg: "джейпег", png: "пе-ен-ге", gif: "гіф",
  wav: "вейв", wma: "ве-ем-а", avi: "ей-ві-ай", mov: "мов", mkv: "ем-ка-ве", pdf: "пе-де-еф",
  docx: "док-ікс", doc: "док", pptx: "пе-пе-те-ікс", ppt: "пе-пе-те", txt: "текст", zip: "зіп", exe: "екзе",
  usb: "ю-ес-бі", "wi-fi": "вай-фай", wifi: "вай-фай", vlc: "ві-ел-сі", html: "ейч-ті-ем-ел", url: "ю-ар-ел",
  ai: "ей-ай", gpt: "джі-пі-ті", chatgpt: "чат джі-пі-ті", ok: "окей", pc: "пі-сі", sd: "ес-ді", hd: "ейч-ді",
  quicktime: "квік-тайм", windows: "віндовс", microsoft: "майкрософт", apple: "еппл", iphone: "айфон",
  ipad: "айпед", mac: "мак", macbook: "макбук", google: "гугл", gemini: "джеміні", youtube: "ютуб",
  powerpoint: "павер-поінт", insert: "інсерт", word: "ворд", excel: "ексель", scratch: "скретч",
  python: "пайтон", canva: "канва", chrome: "хром", android: "андроїд", tiktok: "тікток", zoom: "зум",
  player: "плеєр", media: "медіа", bluetooth: "блютуз", email: "імейл", "e-mail": "імейл",
  бжд: "бе-же-де", пк: "пе-ка", нуш: "нуш", зно: "зно", нмт: "ен-ем-те", ес: "е-ес", оон: "о-о-ен",
};

const LETTERS: Record<string, string> = {
  a: "ей", b: "бі", c: "сі", d: "ді", e: "і", f: "еф", g: "джі", h: "ейч", i: "ай", j: "джей", k: "кей", l: "ел", m: "ем",
  n: "ен", o: "оу", p: "пі", q: "к'ю", r: "ар", s: "ес", t: "ті", u: "ю", v: "ві", w: "дабл-ю", x: "екс", y: "вай", z: "зед",
};
const DIGITS = ["нуль", "один", "два", "три", "чотири", "п’ять", "шість", "сім", "вісім", "дев’ять"];

/** An unknown Latin abbreviation ("XYZ", "MP5") read letter by letter, digits in Ukrainian. */
function spellOut(token: string) {
  return [...token.toLowerCase()].map(ch => LETTERS[ch] ?? (/\d/.test(ch) ? DIGITS[Number(ch)] : ch)).join("-");
}

function spoken(word: string) {
  // Short all-capital Latin abbreviations (with digits) are spelled; ordinary Latin words stay.
  if (/^[A-Z][A-Z0-9]{1,4}$/.test(word) || /^[A-Z]{1,3}\d{1,2}$/.test(word)) return spellOut(word);
  return word;
}

const WORD = /[A-Za-zА-ЩЬЮЯЄІЇҐа-щьюяєіїґ0-9'’]+/g;
const FILE_TYPES = ["mp3", "mp4", "jpg", "jpeg", "png", "gif", "wav", "wma", "avi", "mov", "mkv", "pdf", "docx", "doc", "pptx", "ppt", "txt", "zip", "exe"];
const FILE = new RegExp(`([\\p{L}\\d_-]*)\\.(${FILE_TYPES.join("|")})(?![\\p{L}\\d])`, "giu");

/** Lessons of English or German have whole foreign sentences: the voice reads those as they are. */
function foreignLesson(text: string) {
  const words = text.match(WORD) ?? [];
  return words.filter(w => /[A-Za-z]/.test(w)).length > Math.max(3, words.length * 0.15);
}

/** D-203: `english` — an English course module: read as written, no Ukrainian spellings. */
export function speechText(narration: string, english = false): string {
  let text = narration.trim().replace(/\s+/g, " ");
  if (!english && !foreignLesson(text)) {
    // D-229: the voice says «штучний інтелект», the slide keeps «ШІ».
    text = spokenAi(text);
    // "кіт.jpg", "пісня.mp3", ".mp4": the dot before a file extension is said aloud.
    text = text.replace(FILE, (_whole, name: string, ext: string) => `${name ? name + " " : ""}крапка ${SPOKEN[ext.toLowerCase()]}`);
    text = text.replace(/\b(wi-fi|e-mail)\b/gi, w => SPOKEN[w.toLowerCase()]!);
    text = text.replace(WORD, word => {
      const lower = word.toLowerCase();
      // Brand and program names are capitalised ("Gemini", "QuickTime"); lower-case Latin words stay.
      if (/[A-Za-z]/.test(word)) return SPOKEN[lower] && (/^[A-Z]/.test(word) || FILE_TYPES.includes(lower)) ? SPOKEN[lower] : spoken(word);
      return SPOKEN[lower] && word.length > 1 && word === word.toUpperCase() ? SPOKEN[lower] : word;
    });
  }
  // A voice model may clip the last word of a text that stops without a sentence end.
  return /[.!?…»"]$/.test(text) ? text : `${text}.`;
}
