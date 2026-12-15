/** D-197 (Alex 2026-12-15 «що у нас з неймінгом файлів?»): browsers showed the Cyrillic name that
 * storage put in the download header as gibberish. Downloads get a readable Latin name instead,
 * transliterated by the official Ukrainian table (КМУ №55, 2010). */
const TABLE: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch",
  ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia", "’": "", "'": "", "ʼ": "", ы: "y", э: "e", ё: "io", ъ: "",
};
/** At a word start є ї й ю я are written ye yi y yu ya. */
const START: Record<string, string> = { є: "ye", ї: "yi", й: "y", ю: "yu", я: "ya" };

export function transliterate(text: string): string {
  let out = "";
  const chars = [...text];
  chars.forEach((ch, i) => {
    const lower = ch.toLowerCase();
    const prev = chars[i - 1] ?? "";
    const atStart = !/[\p{L}’'ʼ]/u.test(prev);
    // «зг» is written «zgh» so it is not read as «ж».
    const latin = atStart && START[lower] !== undefined ? START[lower]! : lower === "г" && prev.toLowerCase() === "з" ? "gh" : TABLE[lower];
    if (latin === undefined) { out += ch; return; }
    const next = chars[i + 1] ?? "";
    const upper = ch !== lower;
    out += !upper || !latin ? latin : next && next !== next.toLowerCase() ? latin.toUpperCase() : latin[0]!.toUpperCase() + latin.slice(1);
  });
  return out;
}

/** A safe ASCII file name: Latin letters, digits, spaces, dots, dashes; no more than 120 characters. */
export function downloadName(title: string, extension: string, fallback = "urok"): string {
  const base = transliterate(title.normalize("NFC"))
    .replace(/[«»“”„"]/g, "").replace(/[—–]/g, "-").replace(/[^A-Za-z0-9 ._()-]+/g, " ")
    .replace(/\s+/g, " ").replace(/^[ .-]+|[ .-]+$/g, "").slice(0, 120).trim();
  return `${base || fallback}.${extension}`;
}
