import type { DevOwner } from "@/lib/brainstorm";

/** `none`: never handed over. `assigned`: withdrawn or returned, waits to be handed over again. */
export type HandoffPhase = "none" | "assigned" | "delivered" | "working" | "review" | "verified";
export const HANDOFF_LABEL: Record<HandoffPhase, string> = {
  none: "Не передано", assigned: "Чекає на нову передачу", delivered: "Передано, підтвердження роботи ще немає",
  working: "У роботі", review: "Є результат, чекає на твою перевірку", verified: "Роботу прийнято",
};
export const OWNER_NAME: Record<DevOwner, string> = { claude: "Claude Code", codex: "Codex" };

export interface Handoff {
  plan: string;
  task: string;
  title: string;
  owner: DevOwner;
  phase: HandoffPhase;
  /** Number of log records the parent has seen; an answer to an older state is refused. */
  version: number;
  at?: string;
  pr?: number;
  /** Accepted under the parent's standing permission, not by his own tap. */
  byRule?: true;
  remark?: string;
  /** Why it cannot be handed over now. */
  blocked?: string;
  /** Text for the agent, only while the task is handed over. */
  pack?: string;
}
export interface Handoffs { current: Handoff[]; earlier: Handoff[] }
