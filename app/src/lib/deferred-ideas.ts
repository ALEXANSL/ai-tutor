import type { BrainstormSession } from "./brainstorm";

/** JARVIS M2: something the parent wants to return to, but not now. It reminds on the page only; nothing starts by itself. */
export interface DeferredIdea {
  id: string;
  text: string;
  /** Why it waits, in his own words: shown again on the day as the reason to look now. */
  reason?: string;
  /** Local calendar day (YYYY-MM-DD) from which it asks for attention. */
  due: string;
  /** It also depends on the plan: the first approval after `at` brings it back before `due`. */
  after?: "plan";
  at: string;
  /** Closed ones are kept in the discussion but never remind again. */
  closedAt?: string;
}
export const MAX_IDEAS = 50;
export const MAX_IDEA_LENGTH = 500;

export function openIdeas(s: Pick<BrainstormSession, "ideas">) {
  return (s.ideas ?? []).filter(i => !i.closedAt).sort((a, b) => a.due.localeCompare(b.due));
}

/** Since which local day the idea asks for attention, and why now; null while it waits. */
export function returned(idea: DeferredIdea, answers: BrainstormSession["planAnswers"] | null, today: string, timeZone: string): { since: string; plan: boolean } | null {
  const approved = idea.after === "plan"
    ? (answers ?? []).filter(a => a.status === "approved" && a.at > idea.at).map(a => a.at).sort()[0] : undefined;
  const since = approved && new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(approved));
  if (since && since < idea.due) return { since, plan: true };
  return idea.due <= today ? { since: idea.due, plan: false } : null;
}

export function addIdea(s: BrainstormSession, idea: Pick<DeferredIdea, "id" | "text" | "reason" | "due" | "after">, now: string): BrainstormSession {
  const ideas = s.ideas ?? [];
  // Repeating after a lost answer changes nothing.
  if (ideas.some(i => i.id === idea.id)) return s;
  if (openIdeas(s).length >= MAX_IDEAS) throw new Error(`Тут уже ${MAX_IDEAS} відкладених ідей. Закрий зайві.`);
  const reason = idea.reason?.trim();
  return { ...s, ideas: [...ideas, { id: idea.id, text: idea.text.trim(), due: idea.due, at: now, ...(reason ? { reason } : {}), ...(idea.after ? { after: idea.after } : {}) }] };
}

/**
 * `due` moves the reminder; an approval that already brought the idea back does not do it again. Without it the idea is closed.
 * A closed idea stays closed, also after a late tap on another device.
 */
export function updateIdea(s: BrainstormSession, id: string, due: string | undefined, now: string): BrainstormSession {
  const idea = s.ideas?.find(i => i.id === id);
  if (!idea) throw new Error("Ідею не знайдено.");
  if (idea.closedAt) {
    if (due) throw new Error("Цю ідею вже закрито.");
    return s;
  }
  const met = s.planAnswers?.some(a => a.status === "approved" && a.at > idea.at);
  const next: DeferredIdea = due ? { ...idea, due } : { ...idea, closedAt: now };
  if (met) delete next.after;
  return { ...s, ideas: s.ideas!.map(i => (i.id === id ? next : i)) };
}

export function addDays(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** "2026-12-24" as "24 грудня 2026 р."; a calendar day has no time zone. */
export function dayLabel(day: string) {
  return new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

/** `done` asks for nothing: JARVIS accepted it after the check of all three AIs. */
export type WaitingItem = { key: string; roomId: string; room: string; kind: "plan" | "idea" | "result" | "recall" | "done" | "talk"; text: string; reason?: string; since: string; planApproved?: boolean };
export type WaitingRow = {
  id: string; title: string; archived: boolean;
  /** `why`: what the AIs could not settle without the parent. */
  plan: { createdAt: string; goal: string; why?: string } | null;
  answers: BrainstormSession["planAnswers"] | null;
  ideas: DeferredIdea[] | null;
};

/** Newest first, in a stable order. */
export const byWaiting = (a: WaitingItem, b: WaitingItem) => b.since.localeCompare(a.since) || a.key.localeCompare(b.key);

/** What asks for the parent today: unanswered plans and ideas whose day has come. Each appears once, until he acts on it. */
export function waitingItems(rows: readonly WaitingRow[], today: string, timeZone: string): WaitingItem[] {
  return rows.flatMap((r): WaitingItem[] => {
    const { plan } = r;
    const waits = plan && !r.archived && !r.answers?.some(a => a.plan === plan.createdAt);
    return [
      ...(waits ? [{ key: `${r.id}-plan`, roomId: r.id, room: r.title, kind: "plan" as const, text: plan.goal, ...(plan.why ? { reason: plan.why } : {}), since: plan.createdAt.slice(0, 10) }] : []),
      // An archived discussion is exactly where a deferred idea would get lost, so it still reminds.
      ...openIdeas({ ideas: r.ideas ?? [] }).flatMap(i => {
        const back = returned(i, r.answers, today, timeZone);
        return back ? [{ key: `${r.id}-${i.id}`, roomId: r.id, room: r.title, kind: "idea" as const, text: i.text, reason: i.reason, since: back.since, planApproved: back.plan }] : [];
      }),
    ];
  }).sort(byWaiting);
}
