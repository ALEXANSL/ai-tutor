import type { HandbookStatus } from "./handbook";
import { addDays, ROUND_LENGTH, shuffle, type Rng } from "./times-trainer";
import { JOINS, NOTHING, RULES, type SpellingRule, type WordGroup } from "./ukr-rules";

/**
 * D-259: the spelling trainer. The same five boxes as the multiplication game, but a star belongs to a rule:
 * it grows when the rule is applied to different words, so one remembered word does not light it.
 */
export interface RuleState { box: number; due: string; right: number; wrong: number; /** 1: last answered right, 0: missed. */ words: Record<string, 0 | 1>; /** The round being played: its answers so far and the rule's place before it. */ open?: { round: string; right: number; wrong: number; before: { box: number; due: string } | null } }
export interface LanguageProgress { rules: Record<string, RuleState>; rounds: number }
export interface LanguageAnswer { key: string; correct: boolean; ms: number }
export interface Word { key: string; rule: SpellingRule; group: WordGroup; ask: string; before: string; after: string; /** Letters of the gap; empty for a word asked as a whole. */ gap: string | null; answer: string; options: string[]; full: string; hint: string | null }
export interface LanguageQuestion { word: Word; kind: "choice" | "type"; options: string[]; keys: string[]; again: boolean }
export type RuleLevel = "off" | "dim" | "glow" | "bright" | "gold";

const RULES_IN_ROUND = 5;
const MAX_BOX = 4;
const REST_DAYS = [0, 0, 1, 3, 7];
const VOWELS = [..."аеиіоуюяєї"];
export const emptyLanguage = (): LanguageProgress => ({ rules: {}, rounds: 0 });
const abc = new Intl.Collator("uk");

/** Reads the short notation of ukr-rules.ts. */
export function parseWord(rule: SpellingRule, group: WordGroup, source: string): Word {
  const [text, hint = null] = source.split("|") as [string, string?];
  const base = { rule, group, ask: group.ask ?? rule.ask, hint };
  const done = (word: Omit<Word, "key" | keyof typeof base>): Word => ({ ...base, ...word, key: `${rule.id}/${text.split(" / ")[0]}` });
  const gap = /^(.*)\[(.*)\](.*)$/u.exec(text);
  if (gap) {
    const [, before, letters, after] = gap as unknown as [string, string, string, string];
    const options = group.options ?? rule.options ?? [letters[0]!, letters.length > 1 ? letters : letters + letters];
    return done({ before, after, gap: letters, answer: letters || NOTHING, options, full: `${before}${letters}${after}` });
  }
  if (text.includes(" = ")) {
    const [before, forms] = text.split(" = ") as [string, string];
    const options = forms.split(" / ");
    return done({ before, after: "", gap: null, answer: options[0]!, options, full: before.includes("…") ? before.replace("…", options[0]!).replace(/ \([^)]*\)/u, "") : options[0]! });
  }
  const answer = group.answer!, options = group.options ?? rule.options ?? [];
  const joined = JOINS.includes(answer) ? text.replace(/\((.+?)\)/u, (_, part: string) => `${part}${{ разом: "", окремо: " ", "через дефіс": "-" }[answer]}`) : null;
  return done({ before: text, after: "", gap: null, answer, options, full: joined ?? `${text}: ${answer}` });
}
export const WORDS: readonly Word[] = RULES.flatMap(rule => rule.groups.flatMap(group => group.words.map(word => parseWord(rule, group, word))));
const BY_KEY = new Map(WORDS.map(word => [word.key, word]));
export const findRule = (id: string | null | undefined) => RULES.find(rule => rule.id === id) ?? null;

export function ruleLevel(state: RuleState | undefined): RuleLevel {
  return !state ? "off" : state.box >= MAX_BOX ? "gold" : state.box === 3 ? "bright" : state.box === 2 ? "glow" : "dim";
}
export const rulesKnown = (progress: LanguageProgress) => RULES.filter(rule => (progress.rules[rule.id]?.box ?? 0) >= 3).length;

/** First answers about each word move its rule: up when at least four of five are right, down otherwise. */
export function applyLanguage(progress: LanguageProgress, answers: readonly LanguageAnswer[], today: string, finished: boolean, round: string = today): LanguageProgress {
  const rules = { ...progress.rules }, byRule = new Map<string, Map<string, boolean>>();
  for (const { key, correct } of answers) {
    const word = BY_KEY.get(key);
    if (!word) continue;
    const seen = byRule.get(word.rule.id) ?? new Map<string, boolean>();
    if (!seen.has(key)) seen.set(key, correct);
    byRule.set(word.rule.id, seen);
  }
  for (const [id, seen] of byRule) {
    const old = rules[id], right = [...seen.values()].filter(Boolean).length, wrong = seen.size - right;
    // A round may arrive in parts (the tab was hidden): each part is judged with the earlier ones, from the state before the round.
    const open = old?.open?.round === round ? old.open : { round, right: 0, wrong: 0, before: old ? { box: old.box, due: old.due } : null };
    const played = { ...open, right: open.right + right, wrong: open.wrong + wrong }, asked = played.right + played.wrong, before = played.before;
    const state: RuleState = { box: before?.box ?? 0, due: before?.due ?? today, right: (old?.right ?? 0) + right, wrong: (old?.wrong ?? 0) + wrong, open: played,
      words: { ...old?.words, ...Object.fromEntries([...seen].map(([key, ok]) => [key.slice(id.length + 1), ok ? 1 as const : 0 as const])) } };
    if (played.right / asked < 0.8) { state.box = Math.max(0, Math.min(1, state.box - 2)); state.due = today; }
    // Right before it is due is practice: it moves no star.
    else if (!before || before.due <= today) { state.box = Math.min(MAX_BOX, !before && asked > 1 ? 2 : state.box + 1); state.due = addDays(today, REST_DAYS[state.box]!); }
    rules[id] = state;
  }
  if (finished) for (const [id, { open, ...rest }] of Object.entries(rules)) if (open) rules[id] = rest;
  return { rules, rounds: progress.rounds + (finished ? 1 : 0) };
}

/** Ten letters laid out like a calculator: the right ones, those of the wrong answers and other vowels. */
export function letterKeys(word: Word): string[] {
  const keys = [...new Set([...word.answer, ...word.options.join(""), ...VOWELS])].slice(0, 10);
  return keys.sort(abc.compare);
}

export function languageQuestion(word: Word, typed: boolean, rng: Rng = Math.random): LanguageQuestion {
  const type = typed && word.rule.keypad === true && word.gap !== null && word.gap !== "";
  // Letters keep their usual order; whole forms are mixed, because the right one is written first.
  const options = word.gap === null && !word.rule.options && !word.group.options ? shuffle(word.options, rng) : word.options;
  return { word, kind: type ? "type" : "choice", options, keys: type ? letterKeys(word) : [], again: false };
}

/** Words missed before come first, then new ones; neighbours follow different points of the rule where possible. */
function pickWords(rule: SpellingRule, count: number, state: RuleState | undefined, rng: Rng): Word[] {
  const rank = (word: Word) => { const seen = state?.words[word.key.slice(rule.id.length + 1)]; return seen === 0 ? 0 : seen === undefined ? 1 : 2; };
  const left = shuffle(WORDS.filter(word => word.rule === rule), rng).sort((a, b) => rank(a) - rank(b));
  const picked: Word[] = [];
  while (picked.length < count && left.length) {
    const used = new Set(picked.slice(-(rule.groups.length - 1 || 1)).map(word => word.group));
    const next = left.findIndex(word => !used.has(word.group));
    picked.push(...left.splice(Math.max(0, next), 1));
  }
  return picked;
}

/** Rules the class has reached. Without the diary only the basics and word building are mixed in. */
export function openRules(statuses: Record<string, HandbookStatus> | null): SpellingRule[] {
  return RULES.filter(rule => statuses ? statuses[rule.card] !== "ahead" : rule.section === "base" || rule.section === "word");
}

export function buildLanguageRound(progress: LanguageProgress, today: string, chosen: SpellingRule | null, statuses: Record<string, HandbookStatus> | null, rng: Rng = Math.random): LanguageQuestion[] {
  if (chosen) return pickWords(chosen, ROUND_LENGTH, progress.rules[chosen.id], rng).map((word, i) => languageQuestion(word, i >= 4, rng));
  const box = (rule: SpellingRule) => progress.rules[rule.id]?.box ?? 0;
  const pool = openRules(statuses), known = shuffle(pool.filter(rule => progress.rules[rule.id]), rng).sort((a, b) => box(a) - box(b));
  const due = known.filter(rule => progress.rules[rule.id]!.due <= today).slice(0, RULES_IN_ROUND);
  const weak = known.filter(rule => box(rule) <= 1).length;
  const fresh = shuffle(pool.filter(rule => !progress.rules[rule.id]), rng).sort((a, b) => Number(statuses?.[b.card] === "now") - Number(statuses?.[a.card] === "now"))
    .slice(0, weak >= 4 ? 0 : weak >= 2 ? 2 : RULES_IN_ROUND);
  const rules = [...new Set([...due, ...fresh, ...known])].slice(0, RULES_IN_ROUND);
  const mixed = shuffle(rules, rng), each = Math.ceil(ROUND_LENGTH / Math.max(1, mixed.length));
  const words = mixed.map(rule => pickWords(rule, each, progress.rules[rule.id], rng));
  return Array.from({ length: each }, (_, turn) => words.flatMap((list, i) => list[turn] ? [languageQuestion(list[turn], box(mixed[i]!) >= 2 || (turn > 0 && box(mixed[i]!) >= 1), rng)] : [])).flat().slice(0, ROUND_LENGTH);
}
export const askWordAgain = (q: LanguageQuestion, rng: Rng = Math.random): LanguageQuestion => ({ ...languageQuestion(q.word, false, rng), again: true });
