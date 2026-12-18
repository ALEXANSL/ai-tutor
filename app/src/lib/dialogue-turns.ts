/**
 * Alex 2026-12-18: a multi-turn dialogue «Ви: … ШІ: … Ви: …» on a slide was one run-on paragraph.
 * The slide draws it as chat bubbles, so the turns are found here. Pure text rules, unit-tested.
 */
export interface DialogueTurn { speaker: string; text: string; user: boolean }

const SPEAKER = /(^|[\s.!?…»"”)])(Ви|Я|Користувач|ШІ|ChatGPT|Claude|Gemini|Модель|Асистент|You|User|AI|Assistant)\s*:\s+/gu;
const USERS = new Set(["Ви", "Я", "Користувач", "You", "User"]);

/** Numbered items inside a turn («1) … 2) …») go on their own lines. */
const listLines = (text: string) => text.replace(/\s+(?=\d{1,2}\)\s)/gu, "\n").trim();

/** The turns when the text holds at least two turns by both a person and the AI; otherwise null. */
export function splitDialogue(source: string, result = ""): DialogueTurn[] | null {
  const text = result && [...result.matchAll(SPEAKER)].some(m => m.index === 0) ? `${source} ${result}` : source;
  const marks = [...text.matchAll(SPEAKER)].map(m => ({ speaker: m[2]!, at: m.index! + m[1]!.length, body: m.index! + m[0]!.length }));
  if (marks.length < 2) return null;
  const turns = marks.map((mark, i) => ({ speaker: mark.speaker, user: USERS.has(mark.speaker), text: listLines(text.slice(mark.body, marks[i + 1]?.at ?? text.length).trim().replace(/[ \t]+/g, " ")) }))
    .filter(turn => turn.text);
  const lead = text.slice(0, marks[0]!.at).trim();
  if (lead.length > 80 || turns.length < 2 || !turns.some(t => t.user) || turns.every(t => t.user)) return null;
  return turns;
}

/** A text cut at the last whole sentence that fits, never in the middle of a word. */
export function wholeSentences(text: string, max: number) {
  const clean = text.trim().replace(/\s+/gu, " ");
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max);
  const end = Math.max(...[".", "!", "?", "…"].map(mark => head.lastIndexOf(mark)));
  if (end > max * 0.5) return head.slice(0, end + 1);
  const space = head.lastIndexOf(" ");
  return `${head.slice(0, space > 0 ? space : max).replace(/[\s,;:—–-]+$/u, "")}…`;
}

/** An already stored text that was cut mid-word («Далі — розкл»): drop the broken tail sentence. */
export function withoutBrokenTail(text: string) {
  const clean = text.trim();
  if (/[.!?…»")\]]$/u.test(clean)) return clean;
  const end = Math.max(...[".", "!", "?", "…"].map(mark => clean.lastIndexOf(mark)));
  return end > clean.length * 0.5 ? clean.slice(0, end + 1) : clean;
}
