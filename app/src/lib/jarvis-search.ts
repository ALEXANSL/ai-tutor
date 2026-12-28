import { TOPIC_LABEL, displayTitle, topicOf, type CatalogItem } from "./brainstorm";
import { WORD, normalize, type Fragment } from "./brainstorm-search";
import { REQUEST, SMALL } from "./jarvis-recall";
import { during, whenIn, type Period } from "./jarvis-when";

/**
 * Finds earlier discussions by an ordinary question, best match first. Free, no AI and no index: the words
 * of the question that name its subject, their endings, slips of typing or dictation, and names in two alphabets.
 */
export interface Found { items: CatalogItem[]; /** Nothing has every word: these are only the nearest. */ close: boolean; /** The words that were really looked for, to explain each match. */ words: string }

/** One name, two alphabets: dictation writes «ютуб», the plans say YouTube. Written by their beginnings. */
const NAMES = [
  ["youtube", "ютуб", "ютюб"], ["chatgpt", "чатгпт", "чатджипіті"], ["github", "гітхаб"], ["claude", "клод"], ["gemini", "джеміні", "геміні"],
  ["codex", "кодекс"], ["jarvis", "джарвіс"], ["pictory", "пікторі"], ["elevenlabs", "елевенлабс"], ["supabase", "супабейс"], ["vercel", "версел"], ["shorts", "шортс"],
];
/** «Урок» — «уроці», «книга» — «книзі»: the last letter of a stem may change. */
const SHIFTS = ["кцч", "гзж", "хсш"];
/** Without this much of the question's weight a discussion is not even near. */
const NEAR = 0.5;

/** Longer endings than two letters: «домашнього» — «домашні», «озвучувати» — «озвучення». */
const ENDING = /(?:увати|ювати|ованн?я|уванн?я|енн?я|анн?я|ього|ьому|ого|ому|ими|іми|ями|ами|ою|ею|ії|ій|ої)$/u;
/** A word nobody used yet says less than one that was used, or a stray word would hide a good match. */
const UNUSED = 0.6;
/** «Ім'я» is often typed as «імя». */
const flat = (text: string) => normalize(text).replaceAll("'", "");
const wordsOf = (text: string) => text.match(WORD) ?? [];
const exact = (w: string) => w.length < 4 || /\d/.test(w);
function stem(w: string) {
  if (exact(w)) return w;
  if (w.length === 4) return /[аеиіїоуюяє]$/.test(w) ? w.slice(0, 3) : w;
  const cut = w.replace(ENDING, "");
  return cut.length >= 4 && cut.length < w.length ? cut : w.slice(0, Math.max(4, w.length - 2));
}
/** What a word may begin with, and whether it must also end there. Plain text search: 100 000 records are read each time. */
type Start = { text: string; whole: boolean };
function starts(w: string): Start[] {
  const s = stem(w), last = SHIFTS.find(x => x.includes(s.at(-1)!));
  if (exact(w)) return [{ text: s, whole: true }];
  return last ? [...last].map(c => ({ text: s.slice(0, -1) + c, whole: false })) : [{ text: s, whole: false }];
}
const LETTER = /[\p{L}\p{N}]/u;
const isLetter = (c: string | undefined) => c !== undefined && LETTER.test(c);
/** Calls `hit` with the line of every place where a word begins so; one hit per line is enough. */
function eachLine(text: string, options: readonly Start[], hit: (from: number, to: number) => void) {
  for (const { text: s, whole } of options) {
    for (let at = text.indexOf(s); at >= 0;) {
      const fits = !isLetter(text[at - 1]) && !(whole && isLetter(text[at + s.length]));
      const end = fits ? text.indexOf("\n", at) : -1;
      if (fits) hit(at, end < 0 ? text.length : end);
      at = fits ? (end < 0 ? -1 : text.indexOf(s, end)) : text.indexOf(s, at + 1);
    }
  }
}
const formsOf = (w: string) => { const name = NAMES.find(n => n.some(x => w.startsWith(x))); return name ? [...new Set([w, ...name])] : [w]; };

/** The words that name the subject; a question made only of small words is searched as it is. */
export const isSearchSubject = (w: string) => !SMALL.has(w) && (!REQUEST.test(w) || formsOf(w).length > 1);
function subject(q: string) {
  const all = [...new Set(wordsOf(flat(q)))];
  const named = all.filter(isSearchSubject);
  return named.length ? named : all;
}
/** «Що ми обговорювали» names nothing; «про голос» does. */
const namesSubject = (q: string) => wordsOf(flat(q)).some(isSearchSubject);

/** At most one letter added, lost, changed or swapped with its neighbour. */
export function oneSlip(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

export function searchRooms(items: readonly CatalogItem[], q: string, said?: ReadonlyMap<string, readonly Pick<Fragment, "text">[]>): Found {
  const newest = [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!q.trim()) return { items: newest, close: false, words: "" };
  // One text per discussion, one line per phrase; the title and the summary are the first line.
  const rooms = newest.map(item => {
    const own = [item.title ?? displayTitle(item), item.question, item.verdict, ...(item.tags ?? []), TOPIC_LABEL[topicOf(item)]].filter((t): t is string => Boolean(t));
    const text = flat([own, ...(said?.get(item.id) ?? []).map(f => [f.text])].map(line => line.join(" ").replaceAll("\n", " ")).join("\n"));
    return { item, text, head: text.indexOf("\n") < 0 ? text.length : text.indexOf("\n") };
  });
  type Hit = { head: boolean; lines: Set<number> };

  let vocabulary: string[] | null = null;
  const keys = subject(q).map(word => {
    let forms = formsOf(word);
    const look = () => {
      const options = forms.flatMap(starts);
      return rooms.map((r): Hit => {
        const lines = new Set<number>();
        let head = false;
        eachLine(r.text, options, (from, to) => { lines.add(to); if (from < r.head) head = true; });
        return { head, lines };
      });
    };
    let hits = look();
    // A word nobody ever used is probably a slip: take the used words one letter away from it.
    let slip = false;
    if (word.length >= 5 && !/\d/.test(word) && !hits.some(h => h.lines.size)) {
      if (!vocabulary) {
        // Pieces between spaces repeat a lot, so only the different ones are read letter by letter.
        const pieces = new Set<string>();
        for (const r of rooms) for (const piece of r.text.split(/\s+/)) pieces.add(piece);
        vocabulary = [...new Set([...pieces].flatMap(wordsOf))].filter(w => w.length >= 4);
      }
      const s = stem(word);
      const near = vocabulary.filter(w => [-1, 0, 1].some(d => s.length + d >= 4 && w.length >= s.length + d && oneSlip(s, w.slice(0, s.length + d)))).slice(0, 20);
      if (near.length) { forms = near; slip = true; hits = look(); }
    }
    const used = hits.filter(h => h.lines.size).length;
    return { forms, slip, hits, weight: Math.log(1 + rooms.length / Math.max(1, used)) * (used ? 1 : UNUSED) };
  });

  const total = keys.reduce((sum, k) => sum + k.weight, 0) || 1;
  // The words exactly as typed, small ones and signs («%») too: such a match is never lost.
  const typed = flat(q).trim(), literals = wordsOf(typed).length ? wordsOf(typed) : [typed];
  const scored = rooms.map((r, i) => {
    const perLine = new Map<number, number>();
    let share = 0, title = 0;
    for (const k of keys) {
      const h = k.hits[i]!;
      if (h.lines.size) share += k.weight / total;
      if (h.head) title += k.weight / total;
      for (const line of h.lines) perLine.set(line, (perLine.get(line) ?? 0) + k.weight / total);
    }
    // Words said together in one phrase mean more than the same words scattered over a long talk.
    let together = 0;
    for (const sum of perLine.values()) together = Math.max(together, sum);
    const literal = literals.every(w => (/^\d+$/.test(w) ? new RegExp(`(?<!\\d)${w}(?!\\d)`).test(r.text) : r.text.includes(w)));
    const full = literal || (keys.length > 0 && !keys.some(k => k.slip) && share > 0.999);
    return { item: r.item, full, share, score: share + together + title / 2 + (literal ? 0.5 : 0) };
  });
  const full = scored.filter(x => x.full);
  const list = (full.length ? full : scored.filter(x => x.share >= NEAR)).sort((a, b) => b.score - a.score);
  return { items: list.map(x => x.item), close: !full.length && list.length > 0, words: [...new Set(keys.flatMap(k => k.forms))].join(" ") || q };
}

export interface FoundWhen extends Found { /** The days the answer is limited to. */ when: Period | null; /** Days were asked about, but nothing fits them: the answer is from all days. */ missed: string | null }

/** The same search for a question that may name its days: «що вирішили про голос минулого тижня». */
export function searchWithDays(items: readonly CatalogItem[], q: string, said: ReadonlyMap<string, readonly Fragment[]> | undefined, now: Date, timeZone: string): FoundWhen {
  const when = whenIn(q, now, timeZone);
  if (!when) return { ...searchRooms(items, q, said), when: null, missed: null };
  const inside = during(when, timeZone);
  const then = items.filter(i => inside(i.createdAt) || inside(i.updatedAt) || said?.get(i.id)?.some(f => inside(f.at)));
  const about = namesSubject(when.rest) ? when.rest : "";
  const found = searchRooms(then, about, said);
  // «Розклад на 11 січня»: the date may be what was talked about, not when.
  const mentioned = when.dated ? searchRooms(items, q, said) : null;
  if (mentioned && !mentioned.close && mentioned.items.length) {
    const own = found.close ? [] : found.items;
    return { items: [...new Set([...own, ...mentioned.items])], close: false, words: mentioned.words, when: null, missed: null };
  }
  if (found.items.length) return { ...found, when, missed: null };
  return { ...(about ? searchRooms(items, about, said) : { items: [], close: false, words: "" }), when: null, missed: when.label };
}
