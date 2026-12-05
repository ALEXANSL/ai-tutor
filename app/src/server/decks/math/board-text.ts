/** D-159: Cyrillic words never go into a rendered formula (the server has no fonts for them); a
 * `\text{грн}` or a stray word is moved to the line's note, where the slide font draws it. */
export function splitCyrillic(tex: string): { tex: string; words: string } {
  const words: string[] = [];
  let out = tex.replace(/\\(?:text|mbox|textrm|mathrm|textit|textbf)\s*\{([^{}]*)\}/gu, (match, inner: string) => {
    if (!/[Ѐ-ӿ]/u.test(inner)) return match;
    words.push(inner.trim());
    return "";
  });
  out = out.replace(/[Ѐ-ӿ’'’]+(?:[\s.]+[Ѐ-ӿ’’]+)*\.?/gu, word => { words.push(word.trim()); return ""; });
  return { tex: out.replace(/\\[,;:! ]\s*$/u, "").replace(/\s+$/u, "").trim(), words: words.filter(Boolean).join(" ") };
}
