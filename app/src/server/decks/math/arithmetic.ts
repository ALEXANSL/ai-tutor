/** D-159: a deterministic check of the numbers written on a maths board. Each line without letters
 * ("3/4 + 1/6 = 9/12 + 2/12 = 11/12", "50 000 · 0,08 = 4000") is computed exactly with fractions;
 * a line whose parts are not equal goes back to the editor as a fix. Lines with letters, %, ≈, <, >
 * or anything not understood are skipped (never a false alarm). */

type Q = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const q = (n: bigint, d = 1n): Q => { if (d === 0n) throw new Error("div0"); if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; };
const add = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Q, b: Q) => q(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
const div = (a: Q, b: Q) => q(a.n * b.d, a.d * b.n);
const eq = (a: Q, b: Q) => a.n === b.n && a.d === b.d;

/** Takes the brace group starting at `i` ("{...}"), returns its inside and the index after it. */
function group(s: string, i: number): [string, number] {
  if (s[i] !== "{") { const m = s.slice(i).match(/^\s*(\d|[a-zA-Z])/u); if (!m) throw new Error("group"); return [m[1]!, i + m[0].length]; }
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  throw new Error("brace");
}
/** LaTeX to a plain arithmetic string: \frac → (a)/(b), mixed numbers 2\frac13 → (2+(1)/(3)). */
function plain(tex: string): string {
  let s = tex;
  let out = "";
  for (let i = 0; i < s.length;) {
    const frac = s.slice(i).match(/^\\[dt]?frac/u);
    if (frac) {
      const [a, j] = group(s, i + frac[0].length);
      const [b, k] = group(s, j);
      const whole = out.match(/(\d+)$/u);
      const f = `((${plain(a)})/(${plain(b)}))`;
      if (whole && !/[.\d]$/u.test(out.slice(0, -whole[1]!.length))) out = out.slice(0, -whole[1]!.length) + `(${whole[1]}+${f})`;
      else out += f;
      i = k; continue;
    }
    out += s[i]; i++;
  }
  s = out;
  return s;
}
function normalise(tex: string): string | null {
  let s = tex.replace(/\\left|\\right|\\[,;:! ]|\\quad|\\qquad|~/gu, "").replace(/\s+/gu, "");
  s = s.replace(/\{,\}/gu, ".").replace(/(\d),(?=\d)/gu, "$1.");
  s = s.replace(/\\cdot|\\times|·|×/gu, "*").replace(/\\div|:|÷/gu, "/").replace(/−|–/gu, "-");
  s = s.replace(/\\[dt]?frac/gu, m => m); // kept for plain()
  try { s = plain(s); } catch { return null; }
  s = s.replace(/\{/gu, "(").replace(/\}/gu, ")");
  if (/[^0-9.+\-*/()=^]/u.test(s)) return null; // letters, %, ≈, <, >, \text, … — not checked
  return s;
}

function evaluate(src: string): Q {
  let i = 0;
  const peek = () => src[i];
  const number = (): Q => {
    const m = src.slice(i).match(/^\d+(\.\d+)?/u);
    if (!m) throw new Error("number");
    i += m[0].length;
    const [whole, frac = ""] = m[0].split(".");
    return q(BigInt(whole! + frac), 10n ** BigInt(frac.length));
  };
  const primary = (): Q => {
    if (peek() === "(") { i++; const v = expr(); if (peek() !== ")") throw new Error(")"); i++; return v; }
    return number();
  };
  const power = (): Q => {
    let v = primary();
    if (peek() === "^") {
      i++;
      const e = primary();
      if (e.d !== 1n || e.n < 0n || e.n > 12n) throw new Error("pow");
      let r = q(1n); for (let k = 0n; k < e.n; k++) r = mul(r, v); v = r;
    }
    return v;
  };
  const unary = (): Q => { if (peek() === "-") { i++; return mul(q(-1n), unary()); } if (peek() === "+") { i++; return unary(); } return power(); };
  const term = (): Q => {
    let v = unary();
    for (;;) {
      const c = peek();
      if (c === "*") { i++; v = mul(v, unary()); }
      else if (c === "/") { i++; v = div(v, unary()); }
      else if (c === "(") v = mul(v, unary()); // implicit: 2(3+4)
      else return v;
    }
  };
  const expr = (): Q => {
    let v = term();
    for (;;) {
      const c = peek();
      if (c === "+") { i++; v = add(v, term()); } else if (c === "-") { i++; v = sub(v, term()); } else return v;
    }
  };
  const v = expr();
  if (i !== src.length) throw new Error("rest");
  return v;
}

/** null when the line is not a checkable numeric equality; otherwise whether all its parts agree. */
export function checkEquality(tex: string): { ok: boolean; parts: string[] } | null {
  const s = normalise(tex);
  if (!s || !s.includes("=")) return null;
  const parts = s.split("=");
  if (parts.length < 2 || parts.some(p => !p)) return null;
  try {
    const values = parts.map(evaluate);
    return { ok: values.every(v => eq(v, values[0]!)), parts };
  } catch { return null; }
}

/** The board lines whose arithmetic is wrong, as review fixes (slide numbers from 1). */
export function boardArithmeticFixes(slides: { board?: { tex: string }[] }[]) {
  const fixes: { slide: number; problem: string; fix: string }[] = [];
  slides.forEach((slide, index) => {
    for (const line of slide.board ?? []) {
      const check = checkEquality(line.tex);
      if (check && !check.ok) fixes.push({
        slide: index + 1,
        problem: `Обчислення на дошці неправильне: ${line.tex}`,
        fix: "Перерахуй цей рядок крок за кроком, виправ числа на дошці й у тексті диктора, щоб усі частини рівності були рівні.",
      });
    }
  });
  return fixes;
}
