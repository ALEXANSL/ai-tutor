import type { DevOwner } from "./brainstorm";
import type { GrantTerms } from "./grant";
import { ENOUGH } from "./lesson";

/**
 * JARVIS M4: the acceptance rule tried on results the parent has already answered. Reading only: nothing is
 * accepted and no right changes. An agent's opinion of itself, a new model or many approvals propose nothing.
 */
export interface PastCase {
  owner: DevOwner;
  roomId: string;
  task: string;
  title: string;
  /** The first answer to this result. */
  at: string;
  /** The three AIs had approved it by then. The log has no merge time, so the real rule could only ask more often. */
  rule: boolean;
  returned: boolean;
  /** It went back after it had been accepted. */
  late: boolean;
  remark?: string;
}
export interface Trial {
  owner: DevOwner;
  from: string;
  to: string;
  total: number;
  returned: number;
  late: number;
  /** Requests that would disappear, at most. */
  silent: number;
  /** The rule would have accepted what the parent sent back. */
  wrong: PastCase[];
  /** Sent back, and the rule would have asked too. */
  caught: PastCase[];
  /** Enough sound cases and no mistake. */
  fit: boolean;
}
export const TRIAL_DAYS = 90;
export const OFFER_TERMS: Omit<GrantTerms, "owners"> = { mode: "report", days: 30, max: 5 };

export function tryRule(cases: readonly PastCase[], owner: DevOwner, now: Date): Trial | null {
  const since = now.getTime() - TRIAL_DAYS * 86_400_000;
  const own = cases.filter(c => c.owner === owner && Date.parse(c.at) >= since).sort((a, b) => b.at.localeCompare(a.at));
  if (!own.length) return null;
  const silent = own.filter(c => c.rule), wrong = silent.filter(c => c.returned);
  return {
    owner, from: own.at(-1)!.at, to: own[0]!.at, total: own.length,
    returned: own.filter(c => c.returned).length, late: own.filter(c => c.late).length,
    silent: silent.length, wrong, caught: own.filter(c => c.returned && !c.rule), fit: silent.length >= ENOUGH && !wrong.length,
  };
}

/** Whose results JARVIS proposes to accept. After "leave as is" it waits for as many new sound cases again. */
export function offerFor(cases: readonly PastCase[], owners: readonly DevOwner[], declined: string | undefined, now: Date): DevOwner[] {
  const fresh = declined ? cases.filter(c => c.at > declined) : cases;
  return owners.filter(o => tryRule(cases, o, now)?.fit && tryRule(fresh, o, now)?.fit);
}
