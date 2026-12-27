import type { CatalogItem } from "./brainstorm";
import { WORD, bestFragments, normalize, type Fragment } from "./brainstorm-search";
import { isSearchSubject, searchRooms } from "./jarvis-search";
import { during, whenIn } from "./jarvis-when";

/** «Що ми вже вирішили?» is answered from memory: free, no AI, only what was really decided or agreed. */
export interface Remembered { id: string; title: string; /** `talk`: the discussion itself, for «що ми обговорювали вчора». */ kind: Fragment["kind"] | "talk"; text: string; at: string }
export interface MemoryRoom { item: CatalogItem; said: readonly Fragment[] }

const ASKS = /(^|[^\p{L}])((що|чи|як|коли) (ж )?ми (з тобою )?(вже |таки |тоді |раніше )*(не )?(вирішил|домовил|погодил|постановил)|(яке|які) (в нас |у нас |було |були |наше |наші |моє |мої |останнє |останні |є )*(рішення|домовленост)|нагадай.{0,20}(рішення|домовленост|вирішил|домовил))/u;
/** Asked only with days: without them it may be a new idea. */
const ASKS_TALK = /(^|[^\p{L}])що ми (з тобою )?(вже |тоді )*(обговорювал|обговорил|говорил|розмовлял|розбирал)/u;
const LONG_REQUEST = 200;
const MAX = 5;

/** A short question about what was decided, not an idea that only mentions a decision. */
export function asksWhatWasDecided(message: string) {
  if (message.trim().length > LONG_REQUEST) return false;
  // The days may stand between the words: «що ми вчора вирішили». Which days they are does not matter here.
  const when = whenIn(message, new Date(), "UTC");
  return ASKS.test(when?.rest ?? normalize(message)) || (when !== null && ASKS_TALK.test(when.rest));
}

const ASKING = /^(рішен|домовлен|погодил|постановил|нагада|останн|раніше|таки|тобою|говорил|розмовлял|розбирал)/u;
const subjectOf = (message: string) => (normalize(message).replace(/^(?:джарвісе?|jarvis|мі[аяє])[,!:\s]+/u, "").match(WORD) ?? []).filter(w => (w.length >= 2 || /^\d+$/.test(w)) && isSearchSubject(w) && !ASKING.test(w)).join(" ");

export function remember(message: string, all: readonly MemoryRoom[], now: Date, timeZone: string): Remembered[] {
  const when = whenIn(message, now, timeZone), inside = when && during(when, timeZone);
  // What the AIs agreed has no time of its own: it is as old as the discussion.
  const visible = all.filter(r => r.item.private !== true);
  const rooms = !inside ? visible : visible.map(r => ({ ...r, said: r.said.filter(f => inside(f.at ?? r.item.updatedAt)) }))
    .filter(r => r.said.length || inside(r.item.createdAt) || inside(r.item.updatedAt));
  const row = (r: MemoryRoom, f: Fragment): Remembered => ({ id: r.item.id, title: r.item.title || r.item.question, kind: f.kind, text: f.text, at: f.at ?? r.item.updatedAt });
  const own = (r: MemoryRoom) => r.said.filter(f => f.kind === "decision");
  // The AIs' agreement is shown under its own name and only where the parent decided nothing.
  const decided = (r: MemoryRoom) => (own(r).length ? own(r) : r.said.filter(f => f.kind === "agreed"));

  const about = subjectOf(when?.rest ?? message);
  if (when && !ASKS.test(when.rest)) {
    const found = about ? searchRooms(rooms.map(r => r.item), about, new Map(rooms.map(r => [r.item.id, r.said]))) : null;
    const talks = found ? (found.close ? [] : found.items) : rooms.map(r => r.item).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return talks.slice(0, MAX).map(item => ({ id: item.id, title: item.title || item.question, kind: "talk", text: item.verdict || item.question, at: item.updatedAt }));
  }
  if (!about && when) return rooms.flatMap(r => decided(r).map(f => row(r, f))).sort((a, b) => Number(b.kind === "decision") - Number(a.kind === "decision") || b.at.localeCompare(a.at)).slice(0, MAX);
  if (!about) return rooms.flatMap(r => own(r).map(f => row(r, f))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX);

  const byId = new Map(rooms.map(r => [r.item.id, r]));
  const found = searchRooms(rooms.map(r => r.item), about, new Map(rooms.map(r => [r.item.id, r.said])));
  // A near match is a guess, and a guess must not be told as «we decided».
  if (found.close) return [];
  // Require all topic words in the decision/agreement itself or its room heading.
  // A comment about another topic cannot turn an unrelated decision into an answer.
  const evidence = found.items.flatMap(item => {
    const r = byId.get(item.id)!;
    return r.said.filter(f => f.kind === "decision" || f.kind === "agreed").map(f => ({ r, f }));
  });
  const evidenceItems = evidence.map(({ r }, i) => ({ ...r.item, id: String(i), verdict: null, tags: [] }));
  const evidenceSaid = new Map(evidence.map(({ f }, i) => [String(i), [f]]));
  const exact = searchRooms(evidenceItems, about, evidenceSaid);
  const eligible = new Set(exact.close ? [] : exact.items.map(item => evidence[Number(item.id)]!.f));
  const direct: Remembered[] = [], fallback: Remembered[] = [];
  for (const item of found.items) {
    const r = byId.get(item.id)!;
    const ownHits = bestFragments(own(r).filter(f => eligible.has(f)), found.words, MAX);
    const hits = ownHits.length ? ownHits : bestFragments(r.said.filter(f => f.kind === "agreed" && eligible.has(f)), found.words, MAX);
    if (hits.length) direct.push(...hits.map(f => row(r, f)));
    else fallback.push(...decided(r).filter(f => eligible.has(f)).slice(0, 2).map(f => row(r, f)));
  }
  const priority = (a: Remembered, b: Remembered) => Number(b.kind === "decision") - Number(a.kind === "decision");
  return [...direct.sort(priority), ...fallback.sort(priority)].slice(0, MAX);
}
