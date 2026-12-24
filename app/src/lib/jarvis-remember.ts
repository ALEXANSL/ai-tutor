import type { CatalogItem } from "./brainstorm";
import { WORD, bestFragments, normalize, type Fragment } from "./brainstorm-search";
import { REQUEST, SMALL } from "./jarvis-recall";
import { searchRooms } from "./jarvis-search";

/** «Що ми вже вирішили?» is answered from memory: free, no AI, only what was really decided or agreed. */
export interface Remembered { id: string; title: string; kind: Fragment["kind"]; text: string; at: string }
export interface MemoryRoom { item: CatalogItem; said: readonly Fragment[] }

const ASKS = /(^|[^\p{L}])((що|чи|як|коли) (ж )?ми (з тобою )?(вже |таки |тоді |раніше )*(не )?(вирішил|домовил|погодил|постановил)|(яке|які) (в нас |у нас |було |були |наше |наші |моє |мої |останнє |останні |є )*(рішення|домовленост)|нагадай.{0,20}(рішення|домовленост|вирішил|домовил))/u;
const LONG_REQUEST = 200;
const MAX = 5;

/** A short question about what was decided, not an idea that only mentions a decision. */
export const asksWhatWasDecided = (message: string) => message.trim().length <= LONG_REQUEST && ASKS.test(normalize(message));

const ASKING = /^(рішен|домовлен|погодил|постановил|нагада|останн|раніше|таки|тобою)/u;
const subjectOf = (message: string) => (normalize(message).match(WORD) ?? []).filter(w => w.length >= 2 && !SMALL.has(w) && !REQUEST.test(w) && !ASKING.test(w)).join(" ");

export function remember(message: string, rooms: readonly MemoryRoom[]): Remembered[] {
  const row = (r: MemoryRoom, f: Fragment): Remembered => ({ id: r.item.id, title: r.item.title || r.item.question, kind: f.kind, text: f.text, at: f.at ?? r.item.updatedAt });
  const own = (r: MemoryRoom) => r.said.filter(f => f.kind === "decision");
  // The AIs' agreement is shown under its own name and only where the parent decided nothing.
  const decided = (r: MemoryRoom) => (own(r).length ? own(r) : r.said.filter(f => f.kind === "agreed"));

  const about = subjectOf(message);
  if (!about) return rooms.flatMap(r => own(r).map(f => row(r, f))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX);

  const byId = new Map(rooms.map(r => [r.item.id, r]));
  const found = searchRooms(rooms.map(r => r.item), about, new Map(rooms.map(r => [r.item.id, r.said])));
  // A near match is a guess, and a guess must not be told as «we decided».
  if (found.close) return [];
  return found.items.slice(0, 3).flatMap(item => {
    const r = byId.get(item.id)!, all = decided(r), exact = bestFragments(all, found.words, MAX);
    return (exact.length ? exact : all.slice(0, 2)).map(f => row(r, f));
  }).slice(0, MAX);
}
