import { WORD, normalize, type Fragment } from "./brainstorm-search";
import { during, whenIn } from "./jarvis-when";

/**
 * Finds the earlier discussion a new message goes on with: free, no AI. A wrong link would put foreign
 * decisions in front of the AIs, so without words like «продовжимо» the match has to be much stronger.
 */
export interface RecallRoom { id: string; title: string; question: string; updatedAt: string; archived?: boolean; basedOnId?: string | null; said: readonly Pick<Fragment, "text" | "at">[] }
export interface RecallChoice { id: string; title: string; at: string; gist: string }
export type Recall =
  | { kind: "one"; id: string } | { kind: "choose"; choices: RecallChoice[] }
  /** `asked`: the parent asked to go on with something, but nothing fits. */
  | { kind: "none"; asked: boolean };

const MAX_CHOICES = 3;
/** The rivals this close to the best one are worth asking about. */
const RIVAL = 0.75;
const words = (text: string) => normalize(text).match(WORD) ?? [];

const GO_ON = /(^|[^\p{L}])(продовж|поверн[іиеу]|верн[іи]мос|минулого разу|ми вже|на чому (ми )?зупинил)/u;
const SEPARATE = /(^|[^\p{L}])((нов|окрем)(а|у|ою|ої) (тем|справ|розмов)|не продовжу)/u;
/** Words of a request, not of its subject: long ones by their beginning, short ones whole («без» is not «безпека»). */
export const REQUEST = /^(продовж|поверн|вернім|зупинил|минулог|давай|потріб|можна|можем|можеш|можли|хочу|хочет|хотів|зроб|робит|допомо|розкаж|поясн|підкаж|обговор|розмов|питанн|вирішил|домовил|краще|тільки|просто|якщо|тепер|зараз|потім|після|перед|через|щодо|якого|скільк|джарвіс|chatgpt|gemini|claude)/u;
export const SMALL = new Set(("тема теми тему темі темою справа справи справу справі дуже також будь наш наша наше наші мій моя моє мої мене мені тебе тобі його вона вони воно який яка яке які якої яких яку якій яким якою якими має мають мав мала коли чому куди де щоб або але вже ще про для від над під при без раз разу так ні все всі усі усе це цей ця цю цього цьому той та те того тому ту бути буде було були був " +
  "з із зі у в о а і й б ж до на по як що чи між далі нам нас вам вас ми ви ти він тут там треба скажи").split(" "));
const aboutSubject = (w: string) => (w.length >= 3 || /^\d+$/.test(w)) && !SMALL.has(w) && !REQUEST.test(w);

/** Numbers and codes («12345», «s47b») are compared whole. */
const stem = (w: string) => (w.length >= 5 && !/\d/.test(w) ? w.slice(0, Math.max(4, w.length - 2)) : w);
const has = (text: readonly string[], key: string) => text.some(w => (key.length < 4 || /\d/.test(key) ? w === key : w.startsWith(key)));

export function recall(message: string, rooms: readonly RecallRoom[], now: Date, timeZone: string): Recall {
  const said = normalize(message);
  if (SEPARATE.test(said)) return { kind: "none", asked: false };
  const asked = GO_ON.test(said);
  // «Продовжимо вчорашню розмову»: only the discussions of those days. If there were none, the day is just a word.
  const named = asked ? whenIn(message, now, timeZone) : null, inside = named && during(named, timeZone);
  const then = inside ? rooms.filter(r => inside(r.updatedAt) || r.said.some(f => inside(f.at))) : [];
  const when = then.length ? named : null, pool = when ? then : rooms;
  const keys = [...new Set(words(when?.rest ?? message).filter(aboutSubject).map(stem))];
  const byId = new Map(rooms.map(r => [r.id, r]));
  const latest = [...rooms].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  /** The newest discussion of the same case: this one, or a later one that goes on with it. */
  const newest = (id: string) => latest.find(r => {
    const seen = new Set<string>();
    for (let at: string | null | undefined = r.id; at && !seen.has(at); at = byId.get(at)?.basedOnId) { if (at === id) return true; seen.add(at); }
    return false;
  })!.id;
  const choose = (ids: string[], more = false): Recall => {
    const own = [...new Set(ids.map(newest))].slice(0, MAX_CHOICES);
    if (own.length === 1 && !more) return { kind: "one", id: own[0]! };
    return { kind: "choose", choices: own.map(id => { const r = byId.get(id)!; return { id, title: r.title, at: r.updatedAt, gist: r.said[0]?.text ?? r.question }; }) };
  };

  // «Продовжимо» with no subject: offer what was discussed last, never guess.
  if (!keys.length) {
    if (when) return choose(latest.filter(r => pool.includes(r)).map(r => r.id));
    const recent = latest.filter(r => !r.archived).map(r => r.id);
    return asked && recent.length ? choose(recent, true) : { kind: "none", asked };
  }

  const texts = pool.map(r => ({ id: r.id, head: words(`${r.title}\n${r.question}`), body: words(r.said.map(f => f.text).join("\n")) }));
  // A word found in every discussion («курс») says little; one that was never used says it is a new subject.
  const weight = new Map(keys.map(k => [k, Math.log(1 + pool.length / Math.max(1, texts.filter(t => has(t.head, k) || has(t.body, k)).length))]));
  const total = keys.reduce((sum, k) => sum + weight.get(k)!, 0);
  const found = texts.map(t => {
    const hits = keys.map(k => (has(t.head, k) ? 1 : has(t.body, k) ? 0.8 : 0) * weight.get(k)!);
    return { id: t.id, share: hits.reduce((a, b) => a + b, 0) / total, hits: hits.filter(Boolean).length };
  }).filter(x => (asked ? x.share >= 0.5 : x.share >= 0.6 && x.hits >= 3)).sort((a, b) => b.share - a.share);
  if (!found.length) return { kind: "none", asked };
  return choose(found.filter(x => x.share >= found[0]!.share * RIVAL).map(x => x.id));
}
