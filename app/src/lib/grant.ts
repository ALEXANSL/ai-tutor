import type { BrainstormSession, DevOwner } from "./brainstorm";

/**
 * JARVIS M3, delegated rights. The only thing the parent can delegate so far is accepting a task's result
 * under strict conditions. Without a grant everything is asked, and one approval never creates a grant.
 */
export const GRANT_MODES = ["report", "digest"] as const;
export const GRANT_DAYS = [7, 30, 90] as const;
export const GRANT_LIMITS = [5, 10, 20] as const;
export interface Grant {
  /** When the parent last changed it: a wider right is given only by someone who saw this version. */
  at: string;
  mode: (typeof GRANT_MODES)[number];
  owners: DevOwner[];
  max: number;
  until: string;
  paused?: true;
  /** Each result counted once, also after a retry. */
  used: string[];
}
export type GrantTerms = { mode: Grant["mode"]; owners: DevOwner[]; days: number; max: number };
export type GrantState = "active" | "paused" | "expired" | "spent";
export const MODE_LABEL: Record<Grant["mode"], string> = { report: "Виконувати й повідомляти", digest: "Виконувати з оглядом" };
export const GRANT_LABEL: Record<GrantState, string> = { active: "Діє", paused: "На паузі", expired: "Строк минув", spent: "Ліміт вичерпано" };

export function grantState(g: Grant, now: Date): GrantState {
  if (g.paused) return "paused";
  if (Date.parse(g.until) <= now.getTime()) return "expired";
  return g.used.length >= g.max ? "spent" : "active";
}

export class StaleGrantError extends Error {}
export type GrantChange = { kind: "grant"; terms: GrantTerms } | { kind: "resume" } | { kind: "pause" } | { kind: "revoke" } | { kind: "decline" };

/** Taking a right away always works, also from an old page. Giving one needs the current version. */
export function changeGrant(s: BrainstormSession, change: GrantChange, seen: string | null, now: Date): BrainstormSession {
  const g = s.acceptGrant, at = now.toISOString();
  if (change.kind === "revoke") return { ...s, acceptGrant: undefined };
  // "Leave as is": gives and takes nothing, only stops the proposal.
  if (change.kind === "decline") return { ...s, grantDeclined: at };
  if (change.kind === "pause") return g ? { ...s, acceptGrant: { ...g, at, paused: true } } : s;
  if ((g?.at ?? null) !== seen) throw new StaleGrantError("Дозвіл уже змінився. Перевір його й спробуй ще раз.");
  if (s.private) throw new Error("Це приватна розмова.");
  if (change.kind === "resume") {
    if (!g) throw new StaleGrantError("Дозволу вже немає.");
    return { ...s, acceptGrant: { ...g, at, paused: undefined } };
  }
  const { mode, owners, days, max } = change.terms;
  return { ...s, acceptGrant: { at, mode, owners, max, until: new Date(now.getTime() + days * 86_400_000).toISOString(), used: [] } };
}
