/**
 * D-195: pure helpers for example slides — colouring code like an editor does and reading a small
 * HTML page the way a browser shows it (no CSS, no scripts), so the slide can draw the result beside
 * the code. Nothing here runs the child's code; it only reads the text.
 */

export type CodeTone = "plain" | "tag" | "attr" | "string" | "comment" | "keyword" | "number" | "punct";
export interface CodeRun { text: string; tone: CodeTone }

const KEYWORDS = new Set([
  // Python
  "def", "return", "if", "elif", "else", "for", "while", "in", "not", "and", "or", "import", "from", "as", "class", "True", "False", "None", "print", "input", "range", "len", "break", "continue", "pass", "lambda", "with", "try", "except", "int", "str", "float",
  // JavaScript
  "function", "const", "let", "var", "new", "this", "true", "false", "null", "undefined", "console", "document", "of", "switch", "case", "default", "typeof",
  // Pascal / Basic-like school languages
  "begin", "end", "then", "do", "program", "procedure", "var", "integer", "writeln", "readln", "to",
]);

const isHtml = (language: string) => /^(html?|xml|svg)$/iu.test(language.trim());
const isCss = (language: string) => /^css$/iu.test(language.trim());

/** One line of code split into coloured runs; joined back, the runs give the line exactly. */
export function codeRuns(language: string, line: string): CodeRun[] {
  if (isHtml(language)) return htmlRuns(line);
  if (isCss(language)) return cssRuns(line);
  return genericRuns(language, line);
}

function push(runs: CodeRun[], text: string, tone: CodeTone) {
  if (!text) return;
  const last = runs.at(-1);
  if (last && last.tone === tone) last.text += text;
  else runs.push({ text, tone });
}

function htmlRuns(line: string): CodeRun[] {
  const runs: CodeRun[] = [];
  let i = 0;
  while (i < line.length) {
    if (line.startsWith("<!--", i)) {
      const end = line.indexOf("-->", i + 4);
      const stop = end < 0 ? line.length : end + 3;
      push(runs, line.slice(i, stop), "comment"); i = stop; continue;
    }
    const tag = /^<\/?!?[A-Za-z][\w-]*/u.exec(line.slice(i));
    if (tag) {
      push(runs, tag[0], "tag"); i += tag[0].length;
      // Attributes until the tag closes (or the line ends).
      while (i < line.length && line[i] !== ">") {
        const rest = line.slice(i);
        const space = /^\s+/u.exec(rest);
        if (space) { push(runs, space[0], "plain"); i += space[0].length; continue; }
        const value = /^("[^"]*"?|'[^']*'?)/u.exec(rest);
        if (value) { push(runs, value[0], "string"); i += value[0].length; continue; }
        const name = /^[^\s=>"'/]+/u.exec(rest);
        if (name) { push(runs, name[0], "attr"); i += name[0].length; continue; }
        push(runs, line[i]!, "punct"); i++;
      }
      if (line[i] === ">") { push(runs, ">", "tag"); i++; }
      continue;
    }
    const text = /^[^<]+/u.exec(line.slice(i));
    if (text) { push(runs, text[0], "plain"); i += text[0].length; continue; }
    push(runs, line[i]!, "plain"); i++;
  }
  return runs;
}

function cssRuns(line: string): CodeRun[] {
  const runs: CodeRun[] = [];
  const parts = line.split(/(\/\*.*?\*\/|"[^"]*"|'[^']*'|[{};:]|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%)?)/u);
  let inBlock = line.includes(":") && !line.includes("{");
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("/*")) push(runs, part, "comment");
    else if (/^["']/u.test(part)) push(runs, part, "string");
    else if (/^[{};:]$/u.test(part)) { push(runs, part, "punct"); if (part === "{") inBlock = true; if (part === "}") inBlock = false; }
    else if (/^#|^\d/u.test(part)) push(runs, part, "number");
    else push(runs, part, inBlock && !runs.some(r => r.text.includes(":")) ? "attr" : inBlock ? "plain" : "tag");
  }
  return runs;
}

function genericRuns(language: string, line: string): CodeRun[] {
  const runs: CodeRun[] = [];
  const hash = /^(python|py|bash|sh|ruby)$/iu.test(language.trim());
  const comment = hash ? /^#.*/u : /^\/\/.*/u;
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    const c = comment.exec(rest);
    if (c) { push(runs, c[0], "comment"); break; }
    const string = /^("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`[^`]*`?)/u.exec(rest);
    if (string) { push(runs, string[0], "string"); i += string[0].length; continue; }
    const number = /^\d+(?:\.\d+)?/u.exec(rest);
    if (number) { push(runs, number[0], "number"); i += number[0].length; continue; }
    const word = /^[A-Za-z_][\w]*/u.exec(rest);
    if (word) { push(runs, word[0], KEYWORDS.has(word[0]) ? "keyword" : "plain"); i += word[0].length; continue; }
    const symbol = /^[()[\]{}:;,.=+\-*/<>!%]+/u.exec(rest);
    if (symbol) { push(runs, symbol[0], "punct"); i += symbol[0].length; continue; }
    push(runs, line[i]!, "plain"); i++;
  }
  return runs;
}

// ---------- HTML as the browser shows it ----------

export type PreviewBlockKind = "h1" | "h2" | "h3" | "p" | "li" | "img" | "hr";
export interface PreviewRun { text: string; bold?: boolean; italic?: boolean; link?: boolean }
export interface PreviewBlock { kind: PreviewBlockKind; runs: PreviewRun[]; marker?: string }
export interface HtmlPreview { title: string; blocks: PreviewBlock[] }

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'", nbsp: " ", copy: "©", laquo: "«", raquo: "»", mdash: "—", ndash: "–" };
const decode = (text: string) => text.replace(/&(#\d+|[a-z]+);/giu, (whole, name: string) =>
  name.startsWith("#") ? String.fromCodePoint(Number(name.slice(1))) : ENTITIES[name.toLowerCase()] ?? whole);

/** True when the source looks like HTML that a browser would show as a page. */
export function looksLikeHtml(source: string) { return /<\s*(html|body|h[1-6]|p|ul|ol|li|a|img|div|strong|em|b|i|title|br)\b/iu.test(source); }

/** Reads a small HTML page into what a browser shows without styles: the tab title and the visible
 * blocks in order (headings, paragraphs, list items, pictures by their alt text). */
export function htmlPreview(source: string): HtmlPreview {
  const withoutComments = source.replace(/<!--[\s\S]*?(-->|$)/gu, "").replace(/<!doctype[^>]*>/giu, "");
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/iu.exec(withoutComments)?.[1]?.replace(/\s+/gu, " ").trim() ?? "");
  // Nothing in head (and no scripts or styles) is shown on the page.
  const body = withoutComments.replace(/<head[\s\S]*?(<\/head>|$)/iu, "").replace(/<(script|style|title)[\s\S]*?(<\/\1>|$)/giu, "");
  const blocks: PreviewBlock[] = [];
  const lists: { ordered: boolean; n: number }[] = [];
  const style = { bold: 0, italic: 0, link: 0 };
  let current: PreviewBlock | null = null;
  const close = () => { if (current && (current.runs.some(r => r.text.trim()) || current.kind === "img" || current.kind === "hr")) blocks.push(current); current = null; };
  const open = (kind: PreviewBlockKind, marker?: string) => { close(); current = { kind, runs: [], ...(marker ? { marker } : {}) }; };
  const text = (value: string) => {
    const clean = decode(value.replace(/\s+/gu, " "));
    if (!clean.trim() && !current) return;
    if (!current) open("p");
    const block = current!;
    const run: PreviewRun = { text: block.runs.length ? clean : clean.replace(/^\s+/u, ""), ...(style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}), ...(style.link ? { link: true } : {}) };
    if (run.text) block.runs.push(run);
  };
  const re = /<\s*(\/?)\s*([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/gu;
  for (const match of body.matchAll(re)) {
    if (match[4] !== undefined) { text(match[4]); continue; }
    const closing = match[1] === "/", name = match[2]!.toLowerCase(), attrs = match[3] ?? "";
    if (/^h[1-6]$/u.test(name)) { if (closing) close(); else open(name === "h1" ? "h1" : name === "h2" ? "h2" : "h3"); continue; }
    if (name === "p" || name === "div" || name === "section" || name === "article" || name === "header" || name === "footer" || name === "main" || name === "blockquote") { close(); continue; }
    if (name === "ul" || name === "ol") { close(); if (closing) lists.pop(); else lists.push({ ordered: name === "ol", n: 0 }); continue; }
    if (name === "li") {
      if (closing) { close(); continue; }
      const list = lists.at(-1) ?? { ordered: false, n: 0 };
      list.n++;
      open("li", list.ordered ? `${list.n}.` : "•");
      continue;
    }
    if (name === "br") { if (current) (current as PreviewBlock).runs.push({ text: "\n" }); continue; }
    if (name === "hr") { open("hr"); close(); continue; }
    if (name === "img") {
      const alt = /\balt\s*=\s*("([^"]*)"|'([^']*)')/iu.exec(attrs);
      open("img"); (current as PreviewBlock | null)?.runs.push({ text: decode(alt?.[2] ?? alt?.[3] ?? "") }); close();
      continue;
    }
    if (name === "strong" || name === "b") { style.bold += closing ? -1 : 1; style.bold = Math.max(0, style.bold); continue; }
    if (name === "em" || name === "i") { style.italic += closing ? -1 : 1; style.italic = Math.max(0, style.italic); continue; }
    if (name === "a") { style.link += closing ? -1 : 1; style.link = Math.max(0, style.link); continue; }
  }
  close();
  return { title, blocks: blocks.slice(0, 14) };
}

/** Splits a text example into plain and highlighted parts by the given fragments (first match wins). */
export function highlightParts(source: string, highlight: string[]) {
  const parts: { text: string; marked: boolean }[] = [];
  const marks = highlight.filter(Boolean).sort((a, b) => b.length - a.length);
  let rest = source;
  while (rest) {
    let best: { index: number; text: string } | undefined;
    for (const mark of marks) {
      const index = rest.indexOf(mark);
      if (index >= 0 && (!best || index < best.index)) best = { index, text: mark };
    }
    if (!best) { parts.push({ text: rest, marked: false }); break; }
    if (best.index) parts.push({ text: rest.slice(0, best.index), marked: false });
    parts.push({ text: best.text, marked: true });
    rest = rest.slice(best.index + best.text.length);
  }
  return parts;
}
