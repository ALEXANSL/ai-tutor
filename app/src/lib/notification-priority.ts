/**
 * Audit 2026-12-03, finding 6: the cabinet badge counted every unread event
 * (4440 on prod), so it meant nothing. Only events that need the parent to
 * look or decide count; the rest stay in the notification centre as history.
 * Lesson-quality events are not here: Майстерня fixes content on its own
 * (set-and-forget rule), the parent never answers content questions.
 */
export const DECISION_TYPES = [
  "tutor_name_rejected",
  "safety_alert",
  "pin_lockout",
  "budget_state",
] as const;

export function needsDecision(n: { type: string; severity: string }): boolean {
  return n.severity === "urgent" || (DECISION_TYPES as readonly string[]).includes(n.type);
}

/** PostgREST `or` filter with the same rule as {@link needsDecision}. */
export const NEEDS_DECISION_FILTER = `severity.eq.urgent,type.in.(${DECISION_TYPES.join(",")})`;

/** Badge text: a small number reads as "a few things", never a wall of digits. */
export function badgeCount(count: number): string {
  return count > 99 ? "99+" : String(count);
}
