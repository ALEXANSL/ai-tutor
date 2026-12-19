/**
 * D-231 (Alex 2026-12-19, module 8 slide 26): a checklist written in one line
 * («Документи: ☐ Паспорти ☐ Страховка ☐ Квитки») was drawn as one paragraph while the voice
 * said «кожен пункт окремим рядком». Inline list marks get their own lines here.
 */

const MARKS = "☐□☑☒✅✓✔•▪◦●";
const INLINE_MARK = new RegExp(`[ \\t]+(?=[${MARKS}])`, "gu");
const NUMBERED = /(^|[\s:;.!?…])(\d{1,2})\.\s+(?=\S)/gu;

/** Puts every item of an inline list on its own line; text that is not a list is returned unchanged. */
export function listLines(text: string) {
  let out = text;
  const marks = [...out.matchAll(new RegExp(`[${MARKS}]`, "gu"))].length;
  if (marks >= 2) out = out.replace(INLINE_MARK, "\n");
  // «1. … 2. … 3. …» in one line (in order, at least three) — each number starts a line.
  const numbers = [...out.matchAll(NUMBERED)];
  const inOrder = numbers.filter((m, i, all) => Number(m[2]) === (i ? Number(all[i - 1]![2]) + 1 : 1));
  if (inOrder.length >= 3 && inOrder.length === numbers.length) {
    out = out.replace(NUMBERED, (whole, lead: string, n: string, offset: number) =>
      offset === 0 && !lead ? whole : `${lead.trim() ? lead : ""}\n${n}. `);
  }
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").replace(/^\n/, "");
}
