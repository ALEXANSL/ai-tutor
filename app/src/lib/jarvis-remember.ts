import type { CatalogItem } from "./brainstorm";
import { WORD, bestFragments, normalize, type Fragment } from "./brainstorm-search";
import { isSearchSubject, searchRooms } from "./jarvis-search";
import { during, whenIn } from "./jarvis-when";

/** «Що ми вже вирішили?» is answered from memory: free, no AI, only what was really decided or agreed. */
export interface Remembered { id: string; title: string; /** `talk`: the discussion itself, for «що ми обговорювали вчора». */ kind: Fragment["kind"] | "talk"; text: string; at: string }
export interface MemoryRoom { item: CatalogItem; said: readonly Fragment[] }

// The question must start here, not be embedded in a new instruction. Past/owned
// decisions are distinct from general questions like «Яке рішення краще?».
const ASKS = /^(?:(?:про що|що|чи|як|коли) (?:ж )?ми (?:з тобою )?(?:(?:вже|таки|тоді|раніше) )*(?:не )?(?:вирішил|домовил|погодил|постановил|ухвалил|прийнял)|(?:яке|які) (?:(?:в нас|у нас|було|були|наше|наші|моє|мої) (?:(?:останнє|останні) )?(?:рішення|домовленост)|(?:(?:останнє|останні) )?(?:рішення|домовленост\p{L}*) (?:в нас|у нас|було|були|(?:ми )?(?:(?:вже|раніше|тоді) )*(?:ухвалил|прийнял|вирішил|погодил|постановил|домовил)\p{L}*)(?!\p{L}))|які (?:рішення|домовленості) (?:є )?(?:про|щодо) [\p{L}\p{N}]|нагадай.{0,40}(?:рішення|домовленост|вирішил|домовил|ухвалил|прийнял))/u;
/** Asked only with days: without them it may be a new idea. */
const ASKS_TALK = /^(?:про )?що ми (?:з тобою )?(?:(?:вже|тоді) )*(?:обговорювал|обговорил|говорил|розмовлял|розбирал)/u;
const LONG_REQUEST = 200;
const MAX = 5;

/** Remove conversational lead-ins, never words after the start of the actual question. */
export function memoryLead(message: string): string {
  let question = message.trim(), previous: string;
  do {
    previous = question;
    question = question.replace(/^(?:джарвісе?|jarvis|мі[аяє])[,!:\s]+/iu, "")
      .replace(/^(?:привіт|вітаю|добрий (?:день|ранок|вечір)|доброго (?:дня|ранку|вечора)|скажи(?: мені)?|розкажи(?: мені)?|слухай|ну|добре|будь ласка|пам['’ʼ]ятаєш|а|то)[,!.:\s—–-]+/iu, "")
      .replace(/^[,:\s]+/u, "").trim();
  } while (question !== previous);
  return question.replace(/^можеш нагадати(?!\p{L})/iu, "Нагадай");
}

const decisionAsk = (text: string) => ASKS.test(normalize(memoryLead(text)));

/** A short, single question about a past decision, not a new/compound instruction. */
export function asksWhatWasDecided(message: string) {
  if (message.trim().length > LONG_REQUEST) return false;
  const query = memoryLead(message);
  // Keep requests with a second sentence for ordinary conversation instead of swallowing the command.
  if (/[?!…]\s*[\p{L}\p{N}]|\.\s+\p{L}/u.test(query)) return false;
  // The days may stand between the words: «що ми вчора вирішили».
  const when = whenIn(query, new Date(), "UTC");
  return decisionAsk(when?.rest ?? query) || (when !== null && ASKS_TALK.test(normalize(memoryLead(when.rest))));
}

const ASKING = /^(?:рішен|домовлен|погодил|постановил|ухвалил|прийнял|нагада|останн|раніше|таки|тобою|говорил|розмовлял|розбирал)/u;
const subjectOf = (message: string) => (normalize(memoryLead(message)).replace(/будь\s+ласка/gu, "").match(WORD) ?? []).filter(w => (w.length >= 2 || /^\d+$/.test(w)) && w !== "щось" && isSearchSubject(w) && !ASKING.test(w)).join(" ");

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
  if (when && !decisionAsk(when.rest)) {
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
    const owner = own(r).filter(f => eligible.has(f));
    // A decision that matches by heading alone still outranks an AI agreement.
    const candidates = owner.length ? owner : r.said.filter(f => f.kind === "agreed" && eligible.has(f));
    const hits = bestFragments(candidates, found.words, MAX);
    if (hits.length) direct.push(...hits.map(f => row(r, f)));
    else fallback.push(...candidates.slice(0, 2).map(f => row(r, f)));
  }
  const priority = (a: Remembered, b: Remembered) => Number(b.kind === "decision") - Number(a.kind === "decision");
  return [...direct, ...fallback].sort(priority).slice(0, MAX);
}
