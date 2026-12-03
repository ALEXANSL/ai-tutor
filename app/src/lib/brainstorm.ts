import { z } from "zod";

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
/** A session pauses (Alex decides) when its own spend reaches this cap. */
export const DEFAULT_COST_CAP_USD = 3;
/** The earliest round in which agreement counts: round 1 is only opening positions. */
export const MIN_CONSENSUS_ROUND = 2;

/** One AI's answer in a round. */
export const turnSchema = z.object({
  message: z.string().describe("Твоя репліка в обговоренні українською, до 220 слів."),
  position: z.string().describe("Твоя поточна позиція одним реченням."),
  agree: z.boolean().describe("true, лише якщо ти погоджуєшся зі спільним рішенням, яке вже сформулювали учасники, і не маєш суттєвих заперечень."),
  consensus: z.string().describe("Якщо agree=true: спільне рішення одним-двома реченнями; інакше порожній рядок."),
});
export type Turn = z.infer<typeof turnSchema>;

export const summarySchema = z.object({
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
  agree?: boolean;
  consensus?: string;
  costUsd?: number;
  error?: string;
  at: string;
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
  summary?: Summary & { model: string; costUsd: number };
  /** Why it paused (shown to Alex), when not the regular end of a cycle. */
  note?: string;
  /** A round is in flight until then (two tabs never start the same round). */
  busyUntil?: string;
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
    costCapUsd: DEFAULT_COST_CAP_USD, costUsd: 0, messages: [], createdAt: now, updatedAt: now,
  };
}

/** True when every AI in the round agreed (round ≥ MIN_CONSENSUS_ROUND, no failed turns). */
export function reachedConsensus(turns: BrainstormMessage[], round: number) {
  if (round < MIN_CONSENSUS_ROUND) return false;
  const own = turns.filter(t => t.round === round && t.speaker !== "alex");
  return AGENTS.every(a => own.some(t => t.speaker === a && t.agree === true && !t.error));
}

/** The state after a round finished: consensus, a pause for Alex, or carry on. */
export function afterRound(s: BrainstormSession, round: number, turns: BrainstormMessage[], cost: number): BrainstormSession {
  const messages = [...s.messages, ...turns];
  const costUsd = round6(s.costUsd + cost);
  const failed = turns.filter(t => t.error).length;
  const base = { ...s, round, messages, costUsd, note: undefined };
  if (failed === AGENTS.length) return { ...base, state: "paused", note: "Жоден ШІ не відповів у цьому раунді. Спробуйте продовжити пізніше." };
  if (reachedConsensus(messages, round)) return { ...base, state: "consensus" };
  if (costUsd >= s.costCapUsd) return { ...base, state: "paused", note: `Досягнуто ліміт сесії $${s.costCapUsd.toFixed(2)}. Продовження додасть ще стільки ж.` };
  if (round >= s.pauseAt) return { ...base, state: "paused" };
  return { ...base, state: "running" };
}

/** Alex's comment (optional) and the next cycle of rounds. */
export function continueWith(s: BrainstormSession, comment: string, rounds: number, now: string): BrainstormSession {
  const text = comment.trim();
  const n = clampRounds(rounds);
  const messages = text ? [...s.messages, { round: s.round, speaker: "alex" as const, text, at: now }] : s.messages;
  // A cap that was reached grows by one more cap, so continuing never stops at once.
  const costCapUsd = s.costUsd >= s.costCapUsd ? round6(s.costCapUsd + DEFAULT_COST_CAP_USD) : s.costCapUsd;
  return { ...s, messages, state: "running", pauseAt: s.round + n, roundsPerCycle: n, costCapUsd, note: undefined, summary: undefined, updatedAt: now };
}

export function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

/** The discussion so far, as plain text for the next prompt. */
export function transcript(s: Pick<BrainstormSession, "messages">) {
  return s.messages
    .map(m => {
      const who = AGENT_LABEL[m.speaker];
      if (m.speaker === "alex") return `### Коментар Алекса (після раунду ${m.round})\n${m.text}`;
      if (m.error) return `### Раунд ${m.round} · ${who}\n(не відповів)`;
      const agreed = m.agree ? `\nПогоджується з рішенням: ${m.consensus || "так"}` : "";
      return `### Раунд ${m.round} · ${who}\n${m.text}\nПозиція: ${m.position ?? ""}${agreed}`;
    })
    .join("\n\n");
}

/** The user prompt for one AI in one round. */
export function roundPrompt(s: BrainstormSession, agent: Agent, round: number) {
  const others = AGENTS.filter(a => a !== agent).map(a => AGENT_LABEL[a]).join(" і ");
  const history = transcript(s);
  const lastAlex = [...s.messages].reverse().find(m => m.speaker === "alex");
  const stage = round === 1
    ? "Це перший раунд: дай власну незалежну відповідь, ще не бачачи думок інших."
    : `Це раунд ${round}. Прочитай, що сказали ${others}${lastAlex ? " і останній коментар Алекса" : ""}. Відповідай на конкретні аргументи: що підтримуєш, з чим не згоден і чому, що пропонуєш нового або як поєднати ідеї.`;
  return [
    `Ти — ${AGENT_LABEL[agent]}. Інші учасники: ${others}.`,
    `Питання Алекса:\n${s.question}`,
    history ? `Обговорення досі:\n\n${history}` : "",
    stage,
    lastAlex && lastAlex.round === round - 1 ? `Алекс щойно написав: «${lastAlex.text}». Врахуй це в першу чергу.` : "",
  ].filter(Boolean).join("\n\n");
}

export function summaryPrompt(s: BrainstormSession) {
  return `Питання Алекса:\n${s.question}\n\nОбговорення (${s.round} раундів):\n\n${transcript(s)}\n\nСклади чесний підсумок цього обговорення для Алекса.`;
}

export function money(n: number) {
  return `$${n.toFixed(n < 1 ? 3 : 2)}`;
}
