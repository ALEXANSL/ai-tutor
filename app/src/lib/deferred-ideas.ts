import type { BrainstormSession } from "./brainstorm";

/** JARVIS M2: something the parent wants to return to, but not now. It reminds on the page only; nothing starts by itself. */
export interface DeferredIdea {
  id: string;
  text: string;
  /** Why it waits, in his own words: shown again on the day as the reason to look now. */
  reason?: string;
  /** Local calendar day (YYYY-MM-DD) from which it asks for attention. */
  due: string;
  at: string;
  /** Closed ones are kept in the discussion but never remind again. */
  closedAt?: string;
}
export const MAX_IDEAS = 50;
export const MAX_IDEA_LENGTH = 500;

export function openIdeas(s: Pick<BrainstormSession, "ideas">) {
  return (s.ideas ?? []).filter(i => !i.closedAt).sort((a, b) => a.due.localeCompare(b.due));
}

export function addIdea(s: BrainstormSession, idea: Pick<DeferredIdea, "id" | "text" | "reason" | "due">, now: string): BrainstormSession {
  const ideas = s.ideas ?? [];
  // Repeating after a lost answer changes nothing.
  if (ideas.some(i => i.id === idea.id)) return s;
  if (openIdeas(s).length >= MAX_IDEAS) throw new Error(`Тут уже ${MAX_IDEAS} відкладених ідей. Закрий зайві.`);
  const reason = idea.reason?.trim();
  return { ...s, ideas: [...ideas, { id: idea.id, text: idea.text.trim(), due: idea.due, at: now, ...(reason ? { reason } : {}) }] };
}

/** `due` moves the reminder; without it the idea is closed. A closed idea stays closed, also after a late tap on another device. */
export function updateIdea(s: BrainstormSession, id: string, due: string | undefined, now: string): BrainstormSession {
  const idea = s.ideas?.find(i => i.id === id);
  if (!idea) throw new Error("Ідею не знайдено.");
  if (idea.closedAt) {
    if (due) throw new Error("Цю ідею вже закрито.");
    return s;
  }
  return { ...s, ideas: s.ideas!.map(i => (i.id === id ? { ...i, ...(due ? { due } : { closedAt: now }) } : i)) };
}

export function addDays(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** "2026-12-24" as "24 грудня 2026 р."; a calendar day has no time zone. */
export function dayLabel(day: string) {
  return new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

export type WaitingItem = { key: string; roomId: string; room: string; kind: "plan" | "idea"; text: string; reason?: string; since: string };
export type WaitingRow = {
  id: string; title: string; archived: boolean;
  plan: { createdAt: string; goal: string } | null;
  answers: BrainstormSession["planAnswers"] | null;
  ideas: DeferredIdea[] | null;
};

/** What asks for the parent today: unanswered plans and ideas whose day has come. Each appears once, until he acts on it. */
export function waitingItems(rows: readonly WaitingRow[], today: string): WaitingItem[] {
  return rows.flatMap((r): WaitingItem[] => {
    const { plan } = r;
    const waits = plan && !r.archived && !r.answers?.some(a => a.plan === plan.createdAt);
    return [
      ...(waits ? [{ key: `${r.id}-plan`, roomId: r.id, room: r.title, kind: "plan" as const, text: plan.goal, since: plan.createdAt.slice(0, 10) }] : []),
      // An archived discussion is exactly where a deferred idea would get lost, so it still reminds.
      ...openIdeas({ ideas: r.ideas ?? [] }).filter(i => i.due <= today)
        .map(i => ({ key: `${r.id}-${i.id}`, roomId: r.id, room: r.title, kind: "idea" as const, text: i.text, reason: i.reason, since: i.due })),
    ];
  }).sort((a, b) => b.since.localeCompare(a.since) || a.key.localeCompare(b.key));
}
