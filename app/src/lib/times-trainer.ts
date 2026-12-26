/**
 * D-258: the multiplication-table trainer. Pure rules, shared by the game screen and the server.
 * Spaced repetition with five boxes: a fact answered well is asked again later and later,
 * a mistake brings it back today. No timer is shown and speed never costs anything.
 */
export type FactKey = `${number}x${number}`;
export interface Fact { a: number; b: number; key: FactKey }
export interface FactState { box: number; due: string; right: number; wrong: number }
export interface TrainerProgress { facts: Partial<Record<FactKey, FactState>>; rounds: number }
export interface TrainerAnswer { key: FactKey; correct: boolean; ms: number }
/** choice: pick one of four; type: type the product; factor: 6 · ? = 42; divide: 42 : 6. */
export type QuestionKind = "choice" | "type" | "factor" | "divide";
export interface Question { fact: Fact; a: number; b: number; kind: QuestionKind; answer: number; options: number[]; again: boolean }
export type StarLevel = "off" | "dim" | "glow" | "bright" | "gold";

export const ROUND_LENGTH = 10;
export const QUICK_MS = 6000;
export const MAX_BOX = 4;
/** Days until the next question, by box. */
const REST_DAYS = [0, 0, 1, 3, 7];

export const factKey = (a: number, b: number): FactKey => `${Math.min(a, b)}x${Math.max(a, b)}`;
export const FACTS: readonly Fact[] = Array.from({ length: 8 }, (_, i) => i + 2).flatMap(a =>
  Array.from({ length: 10 - a }, (_, j) => ({ a, b: a + j, key: factKey(a, a + j) })));
const BY_KEY = new Map(FACTS.map(fact => [fact.key, fact]));
export const isFactKey = (value: string): value is FactKey => BY_KEY.has(value as FactKey);
export const emptyProgress = (): TrainerProgress => ({ facts: {}, rounds: 0 });

/** Which table a fact is easiest to work out from; also the order new facts come in. */
const EASY = [2, 5, 9, 4, 3, 6, 8, 7];
const ease = (fact: Fact) => Math.min(EASY.indexOf(fact.a), EASY.indexOf(fact.b));

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function starLevel(state: FactState | undefined): StarLevel {
  if (!state) return "off";
  return state.box >= MAX_BOX ? "gold" : state.box === 3 ? "bright" : state.box === 2 ? "glow" : "dim";
}
export const almostCount = (progress: TrainerProgress) => FACTS.filter(fact => progress.facts[fact.key]?.box === 2).length;
export const learnedCount = (progress: TrainerProgress) => FACTS.filter(fact => (progress.facts[fact.key]?.box ?? 0) >= 3).length;

/** A fact after its first answer of a round. A right answer before the fact is due is practice: it changes no box. */
export function nextState(state: FactState | undefined, answer: Pick<TrainerAnswer, "correct" | "ms">, today: string): FactState {
  const quick = answer.ms <= QUICK_MS;
  const base = state ?? { box: 0, due: today, right: 0, wrong: 0 };
  if (!answer.correct) return { box: Math.max(0, Math.min(1, base.box - 2)), due: today, right: base.right, wrong: base.wrong + 1 };
  const counted = { ...base, right: base.right + 1 };
  if (state && state.due > today) return counted;
  // The top box is for facts recalled at once; every other step is open to a slow answer too.
  const box = !state ? (quick ? 2 : 1) : Math.min(base.box + 1, quick ? MAX_BOX : Math.max(3, base.box));
  return { ...counted, box, due: addDays(today, REST_DAYS[box]!) };
}

/** Only the first answer about a fact counts within one batch. */
export function applyAnswers(progress: TrainerProgress, answers: readonly TrainerAnswer[], today: string, finished: boolean): TrainerProgress {
  const facts = { ...progress.facts }, seen = new Set<FactKey>();
  for (const answer of answers) {
    if (!isFactKey(answer.key) || seen.has(answer.key)) continue;
    seen.add(answer.key);
    facts[answer.key] = nextState(facts[answer.key], answer, today);
  }
  return { facts, rounds: progress.rounds + (finished ? 1 : 0) };
}

export type Rng = () => number;
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j]!, list[i]!]; }
  return list;
}

/** Four different answers: the right one and results of nearby facts, the mistakes children really make. */
export function answerOptions(a: number, b: number, rng: Rng = Math.random): number[] {
  const right = a * b;
  const near = shuffle([(a - 1) * b, (a + 1) * b, a * (b - 1), a * (b + 1)], rng);
  const far = shuffle([right + 10, right - 10, right + 2, right - 2, right + 1], rng);
  const wrong = [...new Set([...near, ...far])].filter(value => value > 1 && value !== right).slice(0, 3);
  return shuffle([right, ...wrong], rng);
}

export function question(fact: Fact, box: number | null, rng: Rng = Math.random, forced?: QuestionKind): Question {
  const [a, b] = rng() < 0.5 ? [fact.a, fact.b] : [fact.b, fact.a];
  const pick = rng();
  const kind = forced ?? (box === null || box === 0 ? "choice" : box < 3 ? "type" : pick < 0.4 ? "type" : pick < 0.7 ? "factor" : "divide");
  const reverse = kind === "factor" || kind === "divide";
  return { fact, a, b, kind, answer: reverse ? b : a * b, options: kind === "choice" ? answerOptions(a, b, rng) : [], again: false };
}

/** The same fact once more after a mistake, a few questions later. */
export function askAgain(previous: Question, rng: Rng = Math.random): Question {
  return { ...question(previous.fact, 0, rng, previous.kind === "choice" ? "choice" : "type"), again: true };
}

/**
 * The next round. Facts that are due and weak come first; new ones join only while few are weak,
 * so a child who knows the table gets through it quickly and one who does not is never flooded.
 */
export function buildRound(progress: TrainerProgress, today: string, table: number | null = null, rng: Rng = Math.random): Question[] {
  const pool = FACTS.filter(fact => table === null || fact.a === table || fact.b === table);
  const box = (fact: Fact) => progress.facts[fact.key]?.box ?? null;
  const known = shuffle(pool.filter(fact => progress.facts[fact.key]), rng);
  const due = known.filter(fact => progress.facts[fact.key]!.due <= today).sort((x, y) => box(x)! - box(y)!).slice(0, ROUND_LENGTH);
  const weak = known.filter(fact => box(fact)! <= 1).length;
  const fresh = shuffle(pool.filter(fact => !progress.facts[fact.key]), rng).sort((x, y) => ease(x) - ease(y))
    .slice(0, weak >= 5 ? 0 : weak >= 2 ? 3 : ROUND_LENGTH);
  const picked = [...due, ...fresh].slice(0, ROUND_LENGTH);
  const rest = known.filter(fact => !picked.includes(fact)).sort((x, y) => box(x)! - box(y)!);
  picked.push(...rest.slice(0, ROUND_LENGTH - picked.length));
  // An easy one opens the round; the others are mixed.
  const order = shuffle(picked, rng);
  const opener = order.reduce((best, fact, i) => ((box(fact) ?? -1) > (box(order[best]!) ?? -1) ? i : best), 0);
  if (order.length) order.unshift(...order.splice(opener, 1));
  // One table has only eight facts: the round is filled with the first of them once more.
  for (let i = 0; order.length < ROUND_LENGTH; i++) order.push(order[i]!);
  return order.map((fact, i) => question(fact, box(fact), rng, order.indexOf(fact) !== i ? "type" : undefined));
}

/** Keeps «7 · 8 = 56» on one line. */
export const glue = (text: string) => text.replace(/(\d) ([·+−:=]) (?=\d)/g, "$1\u00a0$2\u00a0");

/** How to work the product out when it is not remembered yet. Every step is a true equality. */
export function trick(a: number, b: number): string[] {
  const has = (n: number) => a === n || b === n;
  const other = (n: number) => (a === n ? b : a);
  const p = a * b;
  if (has(2)) { const n = other(2); return [`Помножити на 2 означає подвоїти: ${n} + ${n} = ${p}.`]; }
  if (has(5)) { const n = other(5); return [`Помнож на 10 і візьми половину: ${n} · 10 = ${n * 10}, а ${n * 10} : 2 = ${p}.`]; }
  if (has(9)) { const n = other(9); return [`Помнож на 10 і відніми одне число: ${n} · 10 = ${n * 10}, ${n * 10} − ${n} = ${p}.`, `Перевірка: сума цифр ${Math.floor(p / 10)} + ${p % 10} = 9.`]; }
  if (has(4)) { const n = other(4); return [`Подвой двічі: ${n} · 2 = ${n * 2}, ${n * 2} · 2 = ${p}.`]; }
  if (has(3)) { const n = other(3); return [`Подвой і додай ще раз: ${n} · 2 = ${n * 2}, ${n * 2} + ${n} = ${p}.`]; }
  if (has(6)) { const n = other(6); return [`П’ять разів і ще один: ${n} · 5 = ${n * 5}, ${n * 5} + ${n} = ${p}.`]; }
  if (a !== b) return ["Згадай ланцюжок 5, 6, 7, 8: 56 = 7 · 8."];
  if (a === 8) return ["Подвой тричі: 8 · 2 = 16, 16 · 2 = 32, 32 · 2 = 64."];
  return ["Розбий на частини: 7 · 5 = 35, 7 · 2 = 14, 35 + 14 = 49."];
}

/** Names of the map by learned facts. They only ever grow with practice. */
export const MAP_NAMES: readonly [number, string][] = [[0, "Перші вогники"], [6, "Мале сузір’я"], [12, "Велике сузір’я"], [20, "Чумацький Шлях"], [28, "Ціла галактика"], [36, "Уся карта сяє"]];
export function mapName(learned: number) {
  const index = MAP_NAMES.findLastIndex(([from]) => learned >= from);
  return { name: MAP_NAMES[index]![1], next: MAP_NAMES[index + 1] ?? null };
}
