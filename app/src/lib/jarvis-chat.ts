import { AGENT_LABEL, planAnswer, planQuestions, type BrainstormMessage, type BrainstormSession } from "./brainstorm";

export type ChatItem =
  | { kind: "me"; key: string; text: string }
  | { kind: "round"; key: string; round: number; turns: BrainstormMessage[] }
  | { kind: "past"; key: string; verdict: string };

/** The conversation in the order it happened: my words, rounds of the three AIs, conclusions reopened later. */
export function chatItems(s: Pick<BrainstormSession, "question" | "messages" | "pastSummaries">): ChatItem[] {
  const items: ChatItem[] = [{ kind: "me", key: "question", text: s.question }];
  const last = Math.max(0, ...s.messages.map(m => m.round));
  for (let round = 0; round <= last; round++) {
    const turns = s.messages.filter(m => m.round === round && m.speaker !== "alex");
    if (turns.length) items.push({ kind: "round", key: `r${round}`, round, turns });
    s.pastSummaries?.filter(p => p.round === round).forEach((p, i) => items.push({ kind: "past", key: `p${round}-${i}`, verdict: p.verdict }));
    s.messages.filter(m => m.round === round && m.speaker === "alex").forEach((m, i) => items.push({ kind: "me", key: `c${round}-${i}`, text: m.text }));
  }
  return items;
}

const latestTurns = (s: Pick<BrainstormSession, "messages" | "round">) => s.messages.filter(m => m.round === s.round && m.speaker !== "alex" && !m.error);

/** What JARVIS says aloud: the gist and what is needed from the parent. Lists, tasks and prices stay on the screen. */
export function spokenGist(s: BrainstormSession): string {
  if (s.state === "running") return "";
  if (s.devPlan && !planAnswer(s)) {
    const questions = planQuestions(s);
    return `Є план: ${s.devPlan.goal}. ${questions.length ? `Потрібна твоя відповідь. ${questions[0]}${questions.length > 1 ? ` І ще питань: ${questions.length - 1}, вони на екрані.` : ""}` : "Чекаю на твоє погодження."}`;
  }
  if (s.devPlan && planAnswer(s)?.status === "approved") return `План у роботі: ${s.devPlan.goal}.`;
  if (s.summary) return `${s.summary.verdict}${s.summary.nextSteps[0] ? ` Наступний крок: ${s.summary.nextSteps[0]}` : ""}`;
  const turns = latestTurns(s);
  if (!turns.length) return s.note ?? "";
  return `Спільної думки ще немає. ${turns.map(t => `${AGENT_LABEL[t.speaker]}: ${t.position || t.text.slice(0, 200)}`).join(" ")} Що думаєш ти?`;
}

/** Usual price of one more round here; before the first round, the known range. */
export function roundPrice(s: Pick<BrainstormSession, "round" | "costUsd">): [number, number] {
  if (!s.round || !s.costUsd) return [0.1, 0.25];
  const each = s.costUsd / s.round;
  return [each, each];
}

/** One cancellable delay per poll. A competing claim and a no-progress
 * response often describe the same round, so never add their waits. */
export function roundDelay(session: Pick<BrainstormSession, "busyUntil" | "updatedAt">, retryRevision: string | null, now: number) {
  const held = session.busyUntil && Date.parse(session.busyUntil) > now;
  return held || retryRevision === session.updatedAt ? 8000 : 50;
}
