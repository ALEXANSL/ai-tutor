import { teamPrompt, type TeamBrief } from "./brainstorm-team";
import type { DeferredIdea } from "./deferred-ideas";
import { z } from "zod";
import { materialsBlock, type Attachment } from "@/lib/brainstorm-materials";
import type { PrReview, ReviewBy } from "@/lib/brainstorm-review";

/**
 * D-152: «Мозковий штурм ШІ». Alex poses a question; Claude, ChatGPT and Gemini discuss it in
 * rounds. After a cycle of N rounds the session pauses for Alex's comment, then continues another
 * cycle, or stops early when all three agree. Pure rules here (unit-tested); calls live in
 * `server/brainstorm`.
 */

export const BRAINSTORM_TYPE = "brainstorm.session";
export const AGENTS = ["claude", "gpt", "gemini"] as const;
export type Agent = (typeof AGENTS)[number];
export const AGENT_LABEL: Record<Agent | "alex" | "summary", string> = {
  claude: "Claude",
  gpt: "ChatGPT",
  gemini: "Gemini",
  alex: "Алекс",
  summary: "Підсумок",
};

export const DEFAULT_ROUNDS = 5;
export const MAX_ROUNDS_PER_CYCLE = 10;
export const ROUND_CHOICES = [3, 5, 7, 10] as const;
/** «Ще 3 раунди», «ще 5 раундів». */
export const roundsLabel = (n: number) => `${n} ${n === 1 ? "раунд" : n < 5 ? "раунди" : "раундів"}`;
/** A round that was started this many times and never saved is not paid for again. */
export const MAX_ROUND_TRIES = 2;
/** A session pauses (Alex decides) when its own spend reaches this cap. */
export const DEFAULT_COST_CAP_USD = 3;
/** The earliest round in which agreement counts: round 1 is only opening positions. */
export const MIN_CONSENSUS_ROUND = 2;

/** One AI's answer in a round. */
export const replySchema = z.object({
  to: z.enum(["Claude", "ChatGPT", "Gemini"]).describe("Кому з учасників ти відповідаєш."),
  stance: z.enum(["згоден", "не згоден", "доповнюю"]).describe("Твоє ставлення до його останньої думки."),
  point: z.string().describe("Що саме в його аргументі ти підтримуєш, заперечуєш або доповнюєш, одним-двома реченнями."),
});
export type Reply = z.infer<typeof replySchema>;

export const turnSchema = z.object({
  replies: z.array(replySchema).describe("З 2-го раунду: окрема відповідь КОЖНОМУ іншому учаснику на його останню репліку. У 1-му раунді порожній масив."),
  message: z.string().describe("Твоя репліка в обговоренні українською, до 220 слів."),
  position: z.string().describe("Твоя поточна позиція одним реченням."),
  agree: z.boolean().describe("true, лише якщо ти погоджуєшся зі спільним рішенням, яке вже сформулювали учасники, і не маєш суттєвих заперечень."),
  consensus: z.string().describe("Якщо agree=true: спільне рішення одним-двома реченнями; інакше порожній рядок."),
});
export type Turn = z.infer<typeof turnSchema>;

const NAME_BY_WORD: [RegExp, Reply["to"]][] = [[/claude|клод/i, "Claude"], [/gpt|openai|чат/i, "ChatGPT"], [/gemini|джеміні/i, "Gemini"]];
const toName = (v: unknown) => NAME_BY_WORD.find(([re]) => re.test(String(v ?? "")))?.[1];
function toStance(v: unknown): Reply["stance"] {
  const t = String(v ?? "").toLowerCase();
  if (/не\s*зг|disagree|проти|запереч/.test(t)) return "не згоден";
  if (/допов|частк|partly|partial|add|уточн/.test(t)) return "доповнюю";
  return "згоден";
}
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : typeof v === "object" ? "" : String(v));

/**
 * D-152 fix 2: Gemini sees the schema only as text, so its turn can be close but not exact
 * ("частково згоден", "GPT", replies as a map, prose around the JSON). This keeps its content
 * instead of losing the whole turn: names, stances and missing optional fields are normalised;
 * the message itself is never invented.
 */
export function coerceTurn(raw: unknown): unknown {
  let v = raw;
  if (typeof v === "string") {
    const m = v.match(/\{[\s\S]*\}/);
    try { v = m ? JSON.parse(m[0]) : v; } catch { return raw; }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return raw;
  const o = v as Record<string, unknown>;
  const inner = ["result", "data", "turn", "response"].map(k => o[k]).find(x => x && typeof x === "object" && !Array.isArray(x)) as Record<string, unknown> | undefined;
  const t = inner && !("message" in o) ? inner : o;
  const rawReplies = Array.isArray(t.replies) ? t.replies
    : t.replies && typeof t.replies === "object" ? Object.entries(t.replies as Record<string, unknown>).map(([to, point]) => (point && typeof point === "object" ? { to, ...(point as object) } : { to, point })) : [];
  const replies: Reply[] = [];
  for (const r of rawReplies) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const to = toName(x.to ?? x.name ?? x.participant ?? x.speaker);
    const point = str(x.point ?? x.text ?? x.comment ?? x.reply ?? x.reason).trim();
    if (to && point && !replies.some(y => y.to === to)) replies.push({ to, stance: toStance(x.stance ?? x.position ?? x.attitude), point });
  }
  const message = str(t.message ?? t.text ?? t.reply ?? t.answer).trim();
  const agree = t.agree === true || /^(true|так|yes)$/i.test(str(t.agree).trim());
  return {
    replies, message,
    position: str(t.position).trim() || (message.split(/(?<=[.!?])\s/)[0] ?? "").slice(0, 300),
    agree, consensus: agree ? str(t.consensus).trim() : "",
  };
}

// ---------- catalogue: archive, topics, search ----------

/** Topics for the catalogue: a fixed short list keeps filters predictable. */
export const TOPICS = ["lessons", "youtube", "app", "money", "courses", "other"] as const;
export type Topic = (typeof TOPICS)[number];
export const TOPIC_LABEL: Record<Topic, string> = {
  lessons: "📚 Уроки й навчання",
  youtube: "▶️ YouTube і маркетинг",
  app: "🛠 Застосунок і розробка",
  money: "💰 Витрати й сервіси",
  courses: "🎓 Курси й книги",
  other: "💡 Інше",
};

export const summarySchema = z.object({
  title: z.string().describe("Коротка назва обговорення для архіву, 3–8 слів, без лапок."),
  topic: z.enum(TOPICS).describe("Тема для каталогу: lessons — уроки, предмети, навчання дитини; youtube — канал, відео, маркетинг; app — застосунок, розробка, інтерфейс, ШІ-агенти; money — витрати, тарифи, сервіси; courses — дорослі курси, книги; other — інше."),
  tags: z.array(z.string()).describe("2–5 ключових слів для пошуку, з малої літери."),
  verdict: z.string().describe("Головний висновок обговорення: що радять три ШІ, 2–4 речення."),
  agreed: z.array(z.string()).describe("З чим погодились усі."),
  disagreements: z.array(z.string()).describe("Де лишились розбіжності і чиї це позиції."),
  nextSteps: z.array(z.string()).describe("Конкретні наступні кроки для Алекса, від найважливішого."),
});
export type Summary = z.infer<typeof summarySchema>;

export type Speaker = Agent | "alex";
export interface BrainstormMessage {
  round: number;
  speaker: Speaker;
  text: string;
  model?: string;
  position?: string;
  /** D-152 fix: whom this turn answered (round 2+). */
  replies?: Reply[];
  agree?: boolean;
  consensus?: string;
  costUsd?: number;
  error?: string;
  at: string;
}

/** JARVIS: what the parent decided himself. Never written by an AI; a cancelled one keeps its text and date. */
export interface OwnerDecision {
  id: string;
  text: string;
  at: string;
  /** The memory record (an AI's advice) he accepted, when it was not his own wording. */
  from?: string;
  withdrawnAt?: string;
  /** Wordings he corrected, oldest first; `text` is the one in force. */
  versions?: { text: string; at: string }[];
}
export const MAX_DECISIONS = 100;
export const MAX_DECISION_LENGTH = 2000;

/** JARVIS: the parent's answer to one exact version of the development plan. It starts nothing. */
export const PLAN_ANSWERS = ["approved", "returned", "deferred"] as const;
export type PlanAnswerStatus = (typeof PLAN_ANSWERS)[number];
export interface PlanAnswer {
  /** `createdAt` of the plan: a plan made again is a new version and waits for a new answer. */
  plan: string;
  goal: string;
  status: PlanAnswerStatus;
  remark?: string;
  at: string;
  /** JARVIS went on by itself because nothing in the plan needed the parent. */
  by?: "jarvis";
}

export type BrainstormState = "running" | "paused" | "consensus" | "finished" | "stopped";

export interface BrainstormSession {
  id: string;
  question: string;
  state: BrainstormState;
  /** Rounds completed so far. */
  round: number;
  /** The session runs until this round, then pauses for Alex. */
  pauseAt: number;
  roundsPerCycle: number;
  costCapUsd: number;
  costUsd: number;
  messages: BrainstormMessage[];
  summary?: Pick<Summary, "verdict" | "agreed" | "disagreements" | "nextSteps"> & { model: string; costUsd: number };
  /** Conclusions that a later message reopened: shown in the conversation, never given to the AIs. */
  pastSummaries?: { round: number; verdict: string }[];
  /** Why it paused (shown to Alex), when not the regular end of a cycle. */
  note?: string;
  /** The parent explicitly allowed discussing hypotheses when the initial evidence is incomplete. */
  hypotheses?: true;
  /** A round is in flight until then (two tabs never start the same round). */
  busyUntil?: string;
  /** Allowed to run on the server while the page is closed, up to `pauseAt`. Missing in discussions older than this rule. */
  goesOn?: true;
  /** It stopped while the parent was away; cleared when he opens it. */
  awaits?: true;
  /** How many times a round was started; gone once it is saved. */
  tries?: { round: number; n: number };
  /** D-167: the development plan Claude and Codex agreed on after the discussion. */
  devPlan?: DevPlan;
  /** One answer per plan version, oldest first. */
  planAnswers?: PlanAnswer[];
  /** JARVIS M3: tasks ever handed to an agent; who has what now is in the log of each task (`server/jarvis/handoff.ts`). */
  handoffs?: { plan: string; task: string; title: string; owner: DevOwner }[];
  /** JARVIS acts by itself unless the parent asked to be asked about everything in this discussion. */
  askAll?: true;
  /** JARVIS: ideas the parent put off until a day. */
  ideas?: DeferredIdea[];
  /** D-168 catalogue: short name, topic and keywords (from the summary, or Alex's own). */
  title?: string;
  topic?: Topic;
  tags?: string[];
  /** Alex named or filed it himself: the next summary keeps his choice. */
  catalogByAlex?: boolean;
  /** Explicit archive mark; without it, a finished discussion counts as archived. */
  archived?: boolean;
  /** Started from an earlier discussion: its conclusion is the context of this one. */
  basedOn?: { id: string; title: string; verdict: string };
  /** The parent's decisions in force in the earlier discussions, newest first. Filled in for one prompt, never saved. */
  earlierDecisions?: string[];
  /** D-177: Alex's files and library items the AIs read (text only; originals are not kept). */
  attachments?: Attachment[];
  /** D-177: overview of what the app already has (lessons, decks, videos, books), when Alex gave access. */
  libraryIndex?: string;
  /** D-177: the task backlog published to the public repository (tasks only, never the discussion). */
  backlog?: { path: string; url: string; publishedAt: string };
  decisions?: OwnerDecision[];
  /** Outside the memory: it neither reads other discussions nor feeds the case memory, the search and reminders. */
  private?: boolean;
  /** What the parent asked to forget: an AI's statement by its text, his own decision by `decision-<id>` (its text is erased). */
  forgotten?: string[];
  /** D-178: cross-reviews of the PRs that implement the plan, newest last. */
  prReviews?: PrReview[];
  createdAt: string;
  updatedAt: string;
}

export function clampRounds(n: unknown) {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(MAX_ROUNDS_PER_CYCLE, Math.max(1, v)) : DEFAULT_ROUNDS;
}

export function newSession(id: string, question: string, rounds: number, now: string): BrainstormSession {
  const roundsPerCycle = clampRounds(rounds);
  return {
    id, question: question.trim(), state: "running", round: 0, pauseAt: roundsPerCycle, roundsPerCycle,
    costCapUsd: DEFAULT_COST_CAP_USD, costUsd: 0, messages: [], goesOn: true, topic: guessTopic(question), createdAt: now, updatedAt: now,
  };
}

/** True when every AI in the round agreed (round ≥ MIN_CONSENSUS_ROUND, no failed turns). */
export function reachedConsensus(turns: BrainstormMessage[], round: number) {
  if (round < MIN_CONSENSUS_ROUND) return false;
  const own = turns.filter(t => t.round === round && t.speaker !== "alex");
  return AGENTS.every(a => own.some(t => t.speaker === a && t.agree === true && !t.error));
}

/**
 * An AI that failed two rounds in a row (no money on its account, no access) can't agree, so waiting for it
 * only pays the others to repeat themselves. Returns who is out when all the rest agree; two are needed.
 */
export function agreedWithout(turns: BrainstormMessage[], round: number): Agent[] | null {
  if (round < MIN_CONSENSUS_ROUND) return null;
  const turn = (a: Agent, r: number) => turns.find(t => t.round === r && t.speaker === a);
  const out = AGENTS.filter(a => turn(a, round)?.error && turn(a, round - 1)?.error);
  const rest = AGENTS.filter(a => !out.includes(a));
  return out.length > 0 && rest.length >= 2 && rest.every(a => turn(a, round)?.agree === true && !turn(a, round)?.error) ? out : null;
}

/** D-179: rounds without movement before the discussion stops itself. */
export const STALL_ROUNDS = 2;
export const STALL_MIN_ROUND = 4;
export const STALL_SIMILARITY = 0.55;

/** Word stems (first 4 letters, so Ukrainian endings do not matter). */
function stems(text: string) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(w => w.slice(0, 4)));
}

/** How much two positions say the same (0–1, Jaccard of word stems). */
export function similarity(a: string, b: string) {
  const x = stems(a), y = stems(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / (x.size + y.size - common);
}

/**
 * D-179: true when the last STALL_ROUNDS rounds changed nothing: every AI that answered kept its
 * position (or agreed) and Alex did not comment meanwhile. A session that went 31 rounds after
 * agreeing in substance around round 9 cost $7.98; repeating is not discussing.
 */
export function stalled(messages: BrainstormMessage[], round: number) {
  if (round < Math.max(STALL_MIN_ROUND, STALL_ROUNDS + 1)) return false;
  if (messages.some(m => m.speaker === "alex" && m.round >= round - STALL_ROUNDS)) return false;
  const pos = (agent: Agent, r: number) => messages.find(m => m.speaker === agent && m.round === r && !m.error);
  for (let r = round - STALL_ROUNDS + 1; r <= round; r++) {
    let answered = 0;
    for (const agent of AGENTS) {
      const now = pos(agent, r), before = pos(agent, r - 1);
      if (!now) continue;
      answered++;
      if (!before) return false;
      if (!now.agree && similarity(now.position || now.text, before.position || before.text) < STALL_SIMILARITY) return false;
    }
    if (answered < 2) return false;
  }
  return true;
}

/** The state after a round finished: consensus, a pause for Alex, or carry on. */
export function afterRound(s: BrainstormSession, round: number, turns: BrainstormMessage[], cost: number): BrainstormSession {
  const messages = [...s.messages, ...turns];
  const costUsd = round6(s.costUsd + cost);
  const failed = turns.filter(t => t.error).length;
  const base = { ...s, round, messages, costUsd, note: undefined, tries: undefined };
  if (failed === AGENTS.length) return { ...base, state: "paused", note: "Жоден ШІ не відповів у цьому раунді. Спробуй продовжити пізніше." };
  if (reachedConsensus(messages, round)) return { ...base, state: "consensus" };
  const out = agreedWithout(messages, round);
  if (out) {
    const why = out.map(a => `${AGENT_LABEL[a]} не бере участі: ${turnErrorReason(turns.find(t => t.speaker === a)!.error!)}`).join(". ");
    return { ...base, state: "finished", note: `${AGENTS.filter(a => !out.includes(a)).map(a => AGENT_LABEL[a]).join(" і ")} дійшли згоди. ${why}. Думки трьох ШІ немає, тож перевір висновок уважніше.` };
  }
  if (stalled(messages, round)) return { ...base, state: "finished", note: `Позиції не змінювались ${STALL_ROUNDS} раунди поспіль, тож обговорення зупинено й підсумовано, щоб не платити за повтори. Якщо хочеш копнути глибше, напиши повідомлення.` };
  if (costUsd >= s.costCapUsd) return { ...base, state: "paused", note: `Досягнуто ліміт сесії $${s.costCapUsd.toFixed(2)}. Продовження додасть ще стільки ж.` };
  if (round >= s.pauseAt) return { ...base, state: "paused" };
  return { ...base, state: "running" };
}

/** Alex's comment (optional) and the next cycle of rounds. */
export function continueWith(s: BrainstormSession, comment: string, rounds: number, now: string, hypotheses = false): BrainstormSession {
  const text = comment.trim();
  const n = clampRounds(rounds);
  const messages = text ? [...s.messages, { round: s.round, speaker: "alex" as const, text, at: now }] : s.messages;
  // A cap that was reached grows by one more cap, so continuing never stops at once.
  const costCapUsd = s.costUsd >= s.costCapUsd ? round6(s.costCapUsd + DEFAULT_COST_CAP_USD) : s.costCapUsd;
  const pastSummaries = s.summary ? [...(s.pastSummaries ?? []), { round: s.round, verdict: s.summary.verdict }] : s.pastSummaries;
  return { ...s, messages, ...(hypotheses === true ? { hypotheses: true as const } : {}), ...(pastSummaries ? { pastSummaries } : {}), state: "running", pauseAt: s.round + n, roundsPerCycle: n, costCapUsd, goesOn: true, awaits: undefined, tries: undefined, note: undefined, summary: undefined, archived: undefined, updatedAt: now };
}

export function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

/** Repeating the same request (a lost answer, a double tap) changes nothing. */
export function addDecision(s: BrainstormSession, d: Pick<OwnerDecision, "id" | "text" | "from">, now: string): BrainstormSession {
  const decisions = s.decisions ?? [];
  if (s.forgotten?.includes(`decision-${d.id}`)) return s;
  if (decisions.some(x => x.id === d.id || (d.from && x.from === d.from && firstWording(x) === d.text.trim() && !x.withdrawnAt))) return s;
  if (decisions.length >= MAX_DECISIONS) throw new Error(`У цьому обговоренні вже ${MAX_DECISIONS} рішень. Почни нове на його основі.`);
  return { ...s, decisions: [...decisions, { id: d.id, text: d.text.trim(), at: now, ...(d.from ? { from: d.from } : {}) }] };
}

export function withdrawDecision(s: BrainstormSession, id: string, now: string): BrainstormSession {
  if (!s.decisions?.some(d => d.id === id)) throw new Error("Рішення не знайдено.");
  return { ...s, decisions: s.decisions.map(d => (d.id === id && !d.withdrawnAt ? { ...d, withdrawnAt: now } : d)) };
}

export function currentDecisions(s: Pick<BrainstormSession, "decisions">) {
  return (s.decisions ?? []).filter(d => !d.withdrawnAt);
}

/** The version moved on, or another device answered first. The page must be read again. */
export class StalePlanError extends Error {}

/** The wording a decision was recorded with: accepted advice is recognised by it even after a correction. */
export function firstWording(d: OwnerDecision) {
  return d.versions?.[0]?.text ?? d.text;
}

export function decisionRevision(d: OwnerDecision) {
  return 1 + (d.versions?.length ?? 0) + (d.withdrawnAt ? 1 : 0);
}

/** The new wording replaces the old one. `seen` is the revision on the screen, so a newer one is never overwritten blindly. */
export function correctDecision(s: BrainstormSession, id: string, text: string, seen: number, now: string): BrainstormSession {
  const decision = s.decisions?.find(d => d.id === id);
  if (!decision || decision.withdrawnAt) throw new StalePlanError("Цього рішення вже немає серед чинних.");
  const next = text.trim();
  if (decision.text === next) return s;
  if (decisionRevision(decision) !== seen) throw new StalePlanError("Рішення вже змінено на іншому пристрої. Перечитай його.");
  const { at, ...rest } = decision;
  const corrected: OwnerDecision = { ...rest, text: next, at: now, versions: [...(decision.versions ?? []), { text: decision.text, at }] };
  return { ...s, decisions: s.decisions!.map(d => (d.id === id ? corrected : d)) };
}

/** A decision is erased with all its wordings; the advice it came from is forgotten too, or it would come back as a proposal. */
export function forgetDecision(s: BrainstormSession, id: string): BrainstormSession {
  const decision = s.decisions?.find(d => d.id === id);
  if (!decision) return s;
  const marks = [`decision-${id}`, ...(decision.from ? [firstWording(decision)] : [])];
  return { ...s, decisions: s.decisions!.filter(d => d.id !== id), forgotten: [...new Set([...(s.forgotten ?? []), ...marks])] };
}

/** By text, not by position: a new summary that repeats the statement does not bring it back. */
export function forgetStatement(s: BrainstormSession, text: string): BrainstormSession {
  const { summary } = s;
  if (s.forgotten?.includes(text.trim())) return s;
  if (!summary || ![summary.verdict, ...summary.agreed, ...summary.nextSteps, ...summary.disagreements].some(x => x.trim() === text.trim())) {
    throw new Error("Цього запису вже немає в підсумку. Онови сторінку.");
  }
  return { ...s, forgotten: [...(s.forgotten ?? []), text.trim()] };
}

/** The AIs' conclusion without what the parent asked to forget. */
export function rememberedSummary<T extends Partial<Pick<Summary, "verdict" | "agreed" | "nextSteps" | "disagreements">>>(summary: T, forgotten: readonly string[] | null | undefined): T {
  if (!forgotten?.length) return summary;
  const keep = (texts: string[] | undefined) => texts?.filter(x => !forgotten.includes(x.trim()));
  return {
    ...summary, verdict: summary.verdict && forgotten.includes(summary.verdict.trim()) ? "" : summary.verdict,
    agreed: keep(summary.agreed), nextSteps: keep(summary.nextSteps), disagreements: keep(summary.disagreements),
  };
}

/** What a discussion that continues this one starts from. */
export function conclusionOf(s: BrainstormSession) {
  if (s.summary) return rememberedSummary(s.summary, s.forgotten).verdict || "—";
  return s.messages.filter(m => m.position).slice(-3).map(m => m.position).join(" ") || "—";
}

/** The parent's answer to the current plan; undefined while it waits for him. */
export function planAnswer(s: Pick<BrainstormSession, "devPlan" | "planAnswers">) {
  return s.planAnswers?.find(a => a.plan === s.devPlan?.createdAt);
}

export const PLAN_ANSWER_LABEL: Record<PlanAnswerStatus, string> = { approved: "Погоджено", returned: "Повернуто на доопрацювання", deferred: "Відкладено" };

/**
 * `seen` is the answer the parent had on the screen: he may change his own answer, but never overwrite
 * one he has not seen. Repeating the same answer changes nothing.
 */
export function answerPlan(s: BrainstormSession, a: { plan: string; seen: PlanAnswerStatus | "pending"; status: PlanAnswerStatus; remark?: string }, now: string): BrainstormSession {
  if (!s.devPlan || s.devPlan.createdAt !== a.plan) throw new StalePlanError("План уже змінився. Перечитай нову версію й дай відповідь на неї.");
  const remark = a.status === "returned" ? a.remark?.trim() : undefined;
  if (a.status === "returned" && !remark) throw new Error("Напиши, що змінити в плані.");
  const current = planAnswer(s);
  if (current?.status === a.status && current.remark === remark) return s;
  if ((current?.status ?? "pending") !== a.seen) {
    throw new StalePlanError(current ? `На цей план уже є відповідь: «${PLAN_ANSWER_LABEL[current.status]}».` : "Стан плану змінився. Перечитай його.");
  }
  const answer: PlanAnswer = { plan: a.plan, goal: s.devPlan.goal, status: a.status, at: now, ...(remark ? { remark } : {}) };
  return { ...s, planAnswers: [...(s.planAnswers ?? []).filter(x => x.plan !== a.plan), answer] };
}

/**
 * What the AIs could not settle themselves: money, access and ethics (`needsAlex`), and missing consensus.
 * Empty means the plan was written, criticised and finalised by three AIs without an open blocker.
 */
export function planQuestions(s: Pick<BrainstormSession, "devPlan" | "planAnswers">): string[] {
  const plan = s.devPlan;
  if (!plan) return [];
  const answer = s.planAnswers?.at(-1);
  const blockers = (plan.critique ?? []).flatMap(c => c.findings.filter(f => f.severity === "blocker").map(f => `${AGENT_LABEL[c.by]} бачить серйозну проблему: ${f.problem}`));
  return [
    ...plan.needsAlex,
    ...blockers,
    ...(plan.critique?.length ? [] : ["Gemini не змогла перевірити план, тож спільної думки трьох ШІ немає."]),
    // Overlapping files are the agents' own business; a task that can never start is not.
    ...(planDeadlocks(plan).length ? [`План не можна виконати до кінця (${planDeadlocks(plan).join("; ")}). Натисни «Скласти план заново».`] : []),
    ...(answer && answer.plan !== plan.createdAt && answer.status !== "approved" ? ["Ти не погодив попередню версію. Перевір, чи тепер усе гаразд."] : []),
  ];
}

/** JARVIS goes on with a plan that leaves nothing to ask. An answer already given is never touched. */
export function approveBySelf(s: BrainstormSession, now: string): BrainstormSession {
  if (!s.devPlan || s.private || s.askAll || planAnswer(s) || planQuestions(s).length) return s;
  return { ...s, planAnswers: [...(s.planAnswers ?? []), { plan: s.devPlan.createdAt, goal: s.devPlan.goal, status: "approved", at: now, by: "jarvis" }] };
}

/** The plan as an approval request: what is proposed, the risks named, and what an approval does. */
export function planRequestText(s: BrainstormSession, plan: DevPlan) {
  const list = (title: string, items: string[]) => (items.length ? `\n\n${title}\n${items.map(x => `• ${x}`).join("\n")}` : "");
  const answer = planAnswer(s);
  const earlier = (s.planAnswers ?? []).findLast(a => a.plan !== plan.createdAt && a.remark);
  return `План розробки: ${plan.goal}`
    + (answer?.remark ? `\n\nТвоє зауваження: ${answer.remark}` : "")
    + list("Задачі:", plan.tasks.map(t => `${t.title} (${OWNER_LABEL[t.owner]})`))
    + (answer ? list("Потрібно від тебе до старту:", plan.needsAlex) : list("Чому питаю тебе:", planQuestions(s)))
    + list("Ризики, які назвав рецензент чернетки:", (plan.critique ?? []).flatMap(c => c.findings.map(f => f.problem)))
    + (earlier ? `\n\nТвоє зауваження до попередньої версії: ${earlier.remark}` : "")
    + (plan.notes ? `\n\nЯк домовились виконавці: ${plan.notes}` : "")
    + `${s.askAll ? "\n\nПісля погодження передай завдання виконавцям нижче на цій сторінці." : "\n\nПісля погодження завдання підуть у роботу самі."}`;
}

/** The AIs must build on what is already decided instead of reopening it. */
function decisionsContext(s: Pick<BrainstormSession, "decisions" | "earlierDecisions">) {
  const list = currentDecisions(s);
  const earlier = s.earlierDecisions?.length
    ? `Рішення Алекса з попередніх обговорень цієї справи, від новіших до старіших (теж чинні; якщо суперечать, переважає новіше, а рішення цього обговорення переважають усі):\n${s.earlierDecisions.map(d => `- ${d}`).join("\n")}` : "";
  const own = list.length ? `Чинні рішення Алекса (це вже вирішено, спирайся на них; якщо бачиш серйозний ризик, назви його окремо):\n${list.map(d => `- ${d.text}`).join("\n")}` : "";
  return [own, earlier].filter(Boolean).join("\n\n");
}

/** The discussion so far, as plain text for the next prompt. */
export function transcript(s: Pick<BrainstormSession, "messages">) {
  return s.messages
    .map(m => {
      const who = AGENT_LABEL[m.speaker];
      if (m.speaker === "alex") return `### Коментар Алекса (після раунду ${m.round})\n${m.text}`;
      if (m.error) return `### Раунд ${m.round} · ${who}\n(не відповів)`;
      const agreed = m.agree ? `\nПогоджується з рішенням: ${m.consensus || "так"}` : "";
      const replies = m.replies?.length ? `\nВідповіді учасникам:\n${m.replies.map(r => `- ${r.to} (${r.stance}): ${r.point}`).join("\n")}` : "";
      return `### Раунд ${m.round} · ${who}\n${m.text}${replies}\nПозиція: ${m.position ?? ""}${agreed}`;
    })
    .join("\n\n");
}

/** The user prompt for one AI in one round. */
export function roundPrompt(s: BrainstormSession, agent: Agent, round: number, brief?: TeamBrief) {
  const others = AGENTS.filter(a => a !== agent).map(a => AGENT_LABEL[a]).join(" і ");
  const history = transcript(s);
  const lastAlex = [...s.messages].reverse().find(m => m.speaker === "alex");
  const lastWords = AGENTS.filter(a => a !== agent).map(a => {
    const m = [...s.messages].reverse().find(x => x.speaker === a && !x.error);
    return m ? `- ${AGENT_LABEL[a]} (раунд ${m.round}): позиція — ${m.position || m.text.slice(0, 300)}` : `- ${AGENT_LABEL[a]}: ще нічого не сказав`;
  }).join("\n");
  const stage = round === 1
    ? "Це перший раунд: дай власну незалежну відповідь, ще не бачачи думок інших. Поле replies залиш порожнім."
    : [
      `Це раунд ${round}. Ти учасник дискусії, а не окремий консультант: говори з ${others}${lastAlex ? " і врахуй коментар Алекса" : ""}.`,
      `Останні позиції інших:\n${lastWords}`,
      `Обов'язково: у полі replies дай окрему відповідь КОЖНОМУ з них (${others}) на його останню репліку: згоден, не згоден чи доповнюєш і чому. Почни message саме з реакції на їхні аргументи, називаючи їх на ім'я, а не з повтору власної ідеї. Не звертайся до Алекса в message. Якщо інші переконали тебе, змінюй позицію.`,
    ].join("\n\n");
  return [
    `Ти — ${AGENT_LABEL[agent]}. Інші учасники: ${others}.`,
    `Питання Алекса:\n${s.question}`,
    basedOnContext(s),
    decisionsContext(s),
    brief ? teamPrompt(brief, agent) : "",
    materialsBlock(s.attachments, s.libraryIndex),
    history ? `Обговорення досі:\n\n${history}` : "",
    stage,
    lastAlex && lastAlex.round === round - 1 ? `Алекс щойно написав: «${lastAlex.text}». Врахуй це в першу чергу.` : "",
  ].filter(Boolean).join("\n\n");
}

/** A follow-up discussion starts from the earlier one's conclusion. */
function basedOnContext(s: Pick<BrainstormSession, "basedOn">) {
  return s.basedOn ? `Це продовження попереднього обговорення «${s.basedOn.title}». Його висновок:\n${s.basedOn.verdict}` : "";
}

export function summaryPrompt(s: BrainstormSession, brief?: TeamBrief) {
  const decided = decisionsContext(s);
  const materials = materialsBlock(s.attachments, s.libraryIndex);
  return `${brief ? teamPrompt(brief, "summary") + "\n\n" : ""}Питання Алекса:\n${s.question}\n\n${s.basedOn ? `${basedOnContext(s)}\n\n` : ""}${decided ? `${decided}\n\n` : ""}${materials ? `${materials}\n\n` : ""}Обговорення (${s.round} раундів):\n\n${transcript(s)}\n\nСклади чесний підсумок цього обговорення для Алекса.`;
}

export function money(n: number) {
  return `$${n.toFixed(n < 1 ? 3 : 2)}`;
}

/** Others a round-2+ turn must answer: every other AI that has said something before this round. */
export function missingReplies(s: Pick<BrainstormSession, "messages">, agent: Agent, round: number, replies: Reply[]) {
  if (round < 2) return [];
  const answered = new Set(replies.filter(r => r.point.trim()).map(r => r.to));
  return AGENTS.filter(a => a !== agent && s.messages.some(m => m.speaker === a && m.round < round && !m.error))
    .map(a => AGENT_LABEL[a]).filter(name => !answered.has(name as Reply["to"]));
}

/** D-169: file name of a downloaded record. Records are private: never commit them to the (public) repo. */
export function exportPath(s: Pick<BrainstormSession, "id" | "createdAt">) {
  return `brainstorm-${s.createdAt.slice(0, 10)}-${s.id.slice(0, 8)}.md`;
}

const STATE_UK: Record<BrainstormState, string> = {
  running: "йде обговорення", paused: "пауза, чекає коментаря Алекса", consensus: "згоди досягнуто", finished: "завершено", stopped: "зупинено",
};

/** The whole session as Markdown for agents (Claude Code, Codex) and for download. */
export function sessionMarkdown(s: BrainstormSession) {
  const lines = [
    `# Мозковий штурм ШІ: ${s.title || (s.question.split("\n")[0] ?? "").slice(0, 120)}`,
    "",
    `- Сесія: \`${s.id}\``,
    `- Почато: ${s.createdAt.slice(0, 16).replace("T", " ")} UTC · оновлено: ${s.updatedAt.slice(0, 16).replace("T", " ")} UTC`,
    `- Стан: ${STATE_UK[s.state]} · раундів: ${s.round} · вартість: ${money(s.costUsd)}`,
    ...(s.topic || s.tags?.length ? [`- Тема: ${s.topic ? TOPIC_LABEL[s.topic] : "—"}${s.tags?.length ? ` · ключові слова: ${s.tags.join(", ")}` : ""}`] : []),
    ...(s.basedOn ? [`- Продовження обговорення «${s.basedOn.title}» (\`${s.basedOn.id}\`)`] : []),
    "",
    "> Це запис обговорення трьох ШІ для Алекса (власника продукту). Підсумок нижче — рекомендації, а не затверджене рішення:",
    "> перш ніж реалізовувати, звір із `docs/01-requirements.md` і отримай «так» Алекса на зміни, що коштують грошей або змінюють продукт.",
    "",
    "## Питання Алекса",
    "",
    s.question,
    "",
  ];
  const decided = currentDecisions(s);
  if (decided.length) lines.push("## Рішення Алекса", "", ...decided.map(d => `- ${d.text}`), "");
  if (s.summary) {
    const list = (title: string, items: string[]) => (items.length ? [`### ${title}`, "", ...items.map(x => `- ${x}`), ""] : []);
    lines.push("## Підсумок", "", s.summary.verdict, "", ...list("З чим погодились усі", s.summary.agreed),
      ...list("Розбіжності", s.summary.disagreements), ...list("Наступні кроки", s.summary.nextSteps));
  }
  lines.push("## Обговорення", "");
  let round = 0;
  for (const m of s.messages) {
    if (m.speaker === "alex") { lines.push(`### Коментар Алекса (після раунду ${m.round})`, "", m.text, ""); continue; }
    if (m.round !== round) { round = m.round; lines.push(`### Раунд ${round}`, ""); }
    lines.push(`#### ${AGENT_LABEL[m.speaker]}${m.model ? ` (${m.model})` : ""}`, "");
    if (m.error) { lines.push("_(не відповів у цьому раунді)_", ""); continue; }
    if (m.replies?.length) lines.push(...m.replies.map(r => `- **${r.to}** — ${r.stance}: ${r.point}`), "");
    lines.push(m.text, "", `**Позиція:** ${m.position ?? ""}${m.agree ? ` · **згоден:** ${m.consensus || "так"}` : ""}`, "");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** Why an AI missed a round, in plain words for Alex (the technical code stays in the logs). */
export function turnErrorReason(error: string) {
  if (/INCOMPLETE|MAX_TOKENS/i.test(error)) return "відповідь вийшла задовгою й обірвалась";
  if (/SCHEMA|JSON/i.test(error)) return "відповідь прийшла не в тому форматі";
  if (/REFUSAL/i.test(error)) return "модель відмовилась відповідати";
  if (/interrupted|timeout/i.test(error)) return "сервіс не встиг відповісти";
  if (/\b402\b|quota/i.test(error)) return "на рахунку сервісу закінчились гроші";
  if (/rejected|429|quota|key|configured/i.test(error)) return "сервіс відхилив запит (ключ, ліміт або оплата)";
  return "сервіс недоступний";
}

// ---------- D-168: catalogue rules ----------

const FINAL_STATES: BrainstormState[] = ["consensus", "finished", "stopped"];

/** Archived = marked by Alex, or finished and not marked back. */
export function isArchived(s: { state: string; archived?: boolean | null }) {
  return s.archived ?? FINAL_STATES.includes(s.state as BrainstormState);
}

/** The name shown in lists: the catalogue title, or the question's first line. */
export function displayTitle(s: { title?: string | null; question: string }) {
  const t = s.title?.trim();
  if (t) return t;
  const first = (s.question.trim().split("\n")[0] ?? "").trim();
  return first.length > 90 ? `${first.slice(0, 89).trimEnd()}…` : first;
}

const TOPIC_WORDS: [Topic, RegExp][] = [
  ["youtube", /youtube|ютуб|канал|відео|ролик|плейлист|маркетинг|реклам|підписник|обкладинк/i],
  ["courses", /курс(и|ів|у|ам)?\b|книг|дорослих/i],
  ["money", /вартіст|грош|бюджет|тариф|підписк|ціна|цін[иу]|оплат|\$|витрат|кошт/i],
  ["lessons", /урок|слайд|презентац|предмет|домашн|тест|школ|навчан|вчител|історі|математ|географ|літератур|природ/i],
  ["app", /застосун|додат|інтерфейс|сторінк|розробк|codex|claude code|агент|сервер|баз[аиу] даних|github|функці/i],
];

/** A free first guess at the topic; the summary (or Alex) replaces it later. */
export function guessTopic(text: string): Topic {
  return TOPIC_WORDS.find(([, re]) => re.test(text))?.[0] ?? "other";
}

/** Tidy AI or hand-typed keywords: lower case, unique, at most 6. */
export function cleanTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    const v = String(t ?? "").replace(/^#/, "").trim().toLowerCase().slice(0, 40);
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 6);
}

/** One row of the catalogue (read without the whole transcript). */
export interface CatalogItem {
  id: string;
  question: string;
  title?: string | null;
  state: string;
  archived?: boolean | null;
  private?: boolean;
  topic?: string | null;
  tags?: string[] | null;
  verdict?: string | null;
  round: number;
  costUsd: number;
  createdAt: string;
  updatedAt: string;
}

export type CatalogView = "active" | "archive" | "all";
export interface CatalogFilter { view?: CatalogView; topic?: string }

export function topicOf(item: Pick<CatalogItem, "topic" | "question">): Topic {
  return TOPICS.includes(item.topic as Topic) ? (item.topic as Topic) : guessTopic(item.question);
}

/** The list Alex sees: tab (active / archive / all), and topic; newest activity first. */
export function filterCatalog(items: CatalogItem[], f: CatalogFilter) {
  const view = f.view ?? "active";
  return items
    .filter(i => view === "all" || (view === "archive") === isArchived(i))
    .filter(i => !f.topic || topicOf(i) === f.topic)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function catalogCounts(items: CatalogItem[]) {
  const archive = items.filter(i => isArchived(i)).length;
  return { active: items.length - archive, archive, all: items.length };
}

const MONTHS = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];

/** Groups a sorted list by month of last activity: «Грудень 2026». */
export function groupByMonth<T extends { updatedAt: string }>(items: T[]) {
  const groups: { label: string; items: T[] }[] = [];
  for (const i of items) {
    const d = new Date(i.updatedAt);
    const label = `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(i); else groups.push({ label, items: [i] });
  }
  return groups;
}

/** The summary names and files the discussion, unless Alex already did. */
export function withCatalog(s: BrainstormSession, from: { title: string; topic: Topic; tags: string[] }): BrainstormSession {
  if (s.catalogByAlex) return { ...s, tags: s.tags?.length ? s.tags : cleanTags(from.tags) };
  return { ...s, title: from.title.trim().slice(0, 120) || s.title, topic: from.topic, tags: cleanTags(from.tags) };
}

// ---------- D-167: «Почати розробку» — Claude and Codex split the work ----------

export const DEV_OWNERS = ["claude", "codex"] as const;
export type DevOwner = (typeof DEV_OWNERS)[number];

export const devTaskSchema = z.object({
  id: z.string().describe("Короткий номер задачі: T1, T2, …"),
  title: z.string().describe("Що зробити, одним реченням українською."),
  owner: z.enum(DEV_OWNERS).describe("Хто робить: claude (Claude Code) або codex (OpenAI Codex)."),
  why: z.string().describe("Навіщо, з посиланням на домовленість з обговорення."),
  area: z.array(z.string()).describe("Файли або папки репозиторію, які ця задача змінює. Дві задачі різних виконавців не діляться файлами."),
  dependsOn: z.array(z.string()).describe("Номери задач, які мають бути злиті в main раніше; порожньо, якщо незалежна."),
  acceptance: z.array(z.string()).describe("Як перевірити, що зроблено (2–4 пункти)."),
});
export const devPlanSchema = z.object({
  goal: z.string().describe("Що будуємо, 1–2 речення."),
  tasks: z.array(devTaskSchema).describe("3–10 задач, кожна — один невеликий PR."),
  needsAlex: z.array(z.string()).describe("Лише те, що може вирішити тільки Алекс: витрати грошей, нові доступи чи ключі, критична етика (безпека дитини, персональні дані, незворотне видалення), або питання, у якому ви не дійшли згоди. Кожне сформулюй як конкретне запитання. Технічні й змістові рішення ухвали самі. Порожньо, якщо нічого."),
  notes: z.string().describe("Як виконавці домовились: чому саме такий поділ, що змінив рецензент."),
});
export type DevTask = z.infer<typeof devTaskSchema>;
export type DevPlan = z.infer<typeof devPlanSchema> & {
  drafter: string; reviewer: string; costUsd: number; createdAt: string;
  /** D-178: Gemini's and GPT's critique of the architecture and method of Claude's draft. */
  critique?: ReviewBy[];
  /** D-178: every PR of this plan is reviewed by the three AIs without Alex pressing anything. */
  autoReview?: boolean;
};

export function devPlanPath(s: Pick<BrainstormSession, "id" | "createdAt">) {
  return exportPath(s).replace(/\.md$/, "-plan.md");
}

const OWNER_LABEL: Record<DevOwner, string> = { claude: "Claude Code", codex: "Codex" };

/** Without these fixed some task can never start. */
function planDeadlocks(plan: Pick<DevPlan, "tasks">) {
  const problems: string[] = [];
  const ids = new Set(plan.tasks.map(t => t.id));
  if (ids.size !== plan.tasks.length) problems.push("номери задач повторюються");
  for (const t of plan.tasks) for (const d of t.dependsOn) if (!ids.has(d)) problems.push(`${t.id} залежить від невідомої ${d}`);
  // A dependency cycle means nobody can start.
  const seen = new Map<string, number>();
  const byId = new Map(plan.tasks.map(t => [t.id, t]));
  const visit = (id: string): boolean => {
    if (seen.get(id) === 1) return true;
    if (seen.get(id) === 2) return false;
    seen.set(id, 1);
    const cyc = (byId.get(id)?.dependsOn ?? []).some(visit);
    seen.set(id, 2);
    return cyc;
  };
  if (plan.tasks.some(t => visit(t.id))) problems.push("задачі чекають одна на одну по колу");
  return problems;
}

/** Problems that would make the two agents collide or wait forever; empty when the plan is workable. */
export function planProblems(plan: Pick<DevPlan, "tasks">) {
  const problems = planDeadlocks(plan);
  const norm = (a: string) => a.replace(/^\.?\//, "").replace(/\/$/, "");
  for (const a of plan.tasks) for (const b of plan.tasks) {
    if (a.id >= b.id || a.owner === b.owner) continue;
    const clash = a.area.map(norm).find(x => b.area.map(norm).some(y => x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)));
    if (clash) problems.push(`${a.id} (${a.owner}) і ${b.id} (${b.owner}) змінюють те саме: ${clash}`);
  }
  return problems;
}

export function devPlanPrompt(s: BrainstormSession) {
  const materials = materialsBlock(s.attachments, s.libraryIndex);
  const decided = decisionsContext(s);
  const answer = planAnswer(s);
  const summary = s.summary && rememberedSummary(s.summary, s.forgotten);
  const returned = s.devPlan && answer?.status === "returned"
    ? `Алекс повернув попередню версію плану. Його зауваження:\n${answer.remark}\n\nПопередня версія:\n${JSON.stringify({ goal: s.devPlan.goal, tasks: s.devPlan.tasks, needsAlex: s.devPlan.needsAlex })}\n\nВиправ план за зауваженням, а в notes скажи, що саме змінилось і як враховано зауваження.\n\n` : "";
  return `Питання Алекса:\n${s.question}\n\n${materials ? `${materials}\n\n` : ""}${decided ? `${decided}\n\n` : ""}${returned}Підсумок обговорення:\n${summary ? JSON.stringify({ verdict: summary.verdict, agreed: summary.agreed, nextSteps: summary.nextSteps }) : "(немає)"}\n\nОбговорення:\n\n${transcript(s)}`;
}

/** The plan both agents follow; Alex hands it over (download or copy), it is not stored in the repo. */
export function devPlanMarkdown(s: BrainstormSession, plan: DevPlan) {
  const tag = s.id.slice(0, 8);
  const lines = [
    `# План розробки: ${(s.question.split("\n")[0] ?? "").slice(0, 120)}`,
    "",
    `- Обговорення: \`${exportPath(s)}\` · сесія \`${s.id}\``,
    `- План склав ${plan.drafter}, перевірив і погодив ${plan.reviewer} · ${plan.createdAt.slice(0, 16).replace("T", " ")} UTC · ${money(plan.costUsd)}`,
    "",
    `**Мета:** ${plan.goal}`,
    "",
    "## Як працювати за цим планом (Claude Code і Codex)",
    "",
    `1. Бери лише задачі зі своїм виконавцем (\`claude\` — Claude Code, \`codex\` — Codex). Чужі файли з поля «Що змінює» не чіпай.`,
    `2. Задачу з «Чекає на» починай лише тоді, коли PR тих задач уже злито в main (перевір \`git log origin/main --grep "[plan ${tag} T…]"\`).`,
    `3. Одна задача — одна гілка й один PR з назвою \`[plan ${tag} T1] …\`. Перед PR: тести, typecheck, lint. Застосунок сам дає PR на перехресну перевірку Claude, ChatGPT і Gemini (коментар «🧠 Перехресна перевірка»): виправ блокери й важливі зауваження або поясни в PR, чому ні. Зелений PR без блокерів зливає його автор (правило проєкту) і пише результат Алексу.`,
    "4. Якщо задача вимагає змін у чужій зоні або нового платного сервісу — не роби, а напиши Алексу, що потрібно.",
    "5. Документи — джерело правди: рішення спершу в `docs/01-requirements.md` / `docs/STATUS.md`, потім код.",
    "6. Репозиторій публічний: запис обговорення не коміть і не цитуй у PR чи комітах. Публічна версія задач (беклог) лежить у `docs/backlog/`, якщо Алекс її опублікував.",
    "",
  ];
  if (plan.needsAlex.length) lines.push("## Потрібно від Алекса до старту", "", ...plan.needsAlex.map(x => `- ${x}`), "");
  for (const owner of DEV_OWNERS) {
    const own = plan.tasks.filter(t => t.owner === owner);
    if (!own.length) continue;
    lines.push(`## ${OWNER_LABEL[owner]}`, "");
    for (const t of own) {
      lines.push(`### ${t.id}. ${t.title}`, "", `- **Навіщо:** ${t.why}`, `- **Що змінює:** ${t.area.map(a => `\`${a}\``).join(", ") || "—"}`,
        `- **Чекає на:** ${t.dependsOn.join(", ") || "нічого, можна починати"}`, "- **Готово, коли:**", ...t.acceptance.map(a => `  - ${a}`), "");
    }
  }
  if (plan.notes) lines.push("## Як домовились", "", plan.notes, "");
  const critique = (plan.critique ?? []).filter(c => c.findings.length);
  if (critique.length) {
    lines.push("## Що зауважили рецензенти архітектури", "");
    for (const c of critique) lines.push(`- **${AGENT_LABEL[c.by]}:** ${c.summary}`, ...c.findings.map(f => `  - ${f.severity}: ${f.problem} → ${f.fix}`));
    lines.push("");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
