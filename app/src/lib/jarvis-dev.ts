import { z } from "zod";

/**
 * JARVIS: development ordered from the parent's cabinet. An order goes to one coding AI; the only proof of work is a
 * pull request on GitHub, so "sent" never reads as "done".
 */
export const DEV_AGENTS = ["claude", "gemini", "codex"] as const;
export type DevAgent = (typeof DEV_AGENTS)[number];
export const DEV_AGENT_NAME: Record<DevAgent, string> = { claude: "Claude Code", gemini: "Gemini (Jules)", codex: "Codex" };
export const MAX_ORDER_TEXT = 8000;
export const MAX_REMARK = 2000;

/**
 * `new`: not sent. `sending`: claimed, the answer is not known yet. `unsure`: the connection broke, it may or may not
 * have started, so it is never repeated by itself. `sent`: the AI has started.
 */
export type DevState = "new" | "sending" | "unsure" | "failed" | "sent" | "pr" | "merged" | "closed";
export type Checks = "wait" | "pass" | "fail";
export interface DevRun { at: string; by: "parent" | "jarvis"; remark?: string; url?: string; /** Session of the AI, to ask it for the state. */ session?: string }
export interface DevOrder {
  version: 1; revision: number; id: string; agent: DevAgent; title: string; text: string; state: DevState;
  createdAt: string; updatedAt: string;
  runs: DevRun[];
  /** Why the last sending failed, in the parent's words. */
  error?: string;
  pr?: { number: number; url: string; sha: string; checks: Checks; at: string };
  /** A task of an approved plan: its result is accepted there. */
  plan?: { room: string; task: string };
}

export const orderSchema = z.strictObject({
  id: z.uuid(), agent: z.enum(DEV_AGENTS), text: z.string().trim().min(5, "Опиши, що зробити.").max(MAX_ORDER_TEXT, `Опис задовгий: до ${MAX_ORDER_TEXT} символів.`),
});

export const devTag = (id: string) => `[jarvis ${id.slice(0, 8)}]`;
export const orderTitle = (text: string) => {
  const first = text.trim().split(/(?<=[.!?…])\s|\n/u)[0]!.replace(/[.!…]+$/u, "");
  return first.length > 100 ? `${first.slice(0, 99).replace(/\s+\S*$/u, "")}…` : first;
};

const SENDING_MS = 2 * 60_000;
/** The page or the server died between the claim and the answer: the outcome is unknown, not "still sending". */
export const stateNow = (o: Pick<DevOrder, "state" | "updatedAt">, now: number): DevState => o.state === "sending" && now - Date.parse(o.updatedAt) > SENDING_MS ? "unsure" : o.state;

/** A new run is possible: never while one is on its way. `sure`: the parent has looked and says nothing is running. */
export const canSend = (state: DevState, sure: boolean) => state === "new" || state === "failed" || (state === "unsure" && sure);
export const isOpen = (s: DevState) => s !== "merged" && s !== "closed";

export function devStatus(o: Pick<DevOrder, "agent" | "pr" | "runs" | "error" | "plan">, state: DevState): { text: string; turn: "you" | "agents" | "draft" | "done" } {
  const who = DEV_AGENT_NAME[o.agent];
  switch (state) {
    case "new": return { text: o.agent === "codex" ? "Чекає: скопіюй текст у Codex" : "Створено, ще не запущено", turn: "draft" };
    case "sending": return { text: `Передаю: ${who}`, turn: "agents" };
    case "unsure": return { text: "Зв’язок обірвався: перевір, чи завдання почалося", turn: "you" };
    case "failed": return { text: `Не запустилось: ${o.error ?? "невідома помилка"}`, turn: "you" };
    case "sent": return { text: `${who} працює`, turn: "agents" };
    case "pr": return o.pr?.checks === "fail" ? { text: "Є зміни, але перевірки не пройдено", turn: "you" }
      : o.pr?.checks === "pass" ? (o.plan ? { text: "Зміни готові, три ШІ перевіряють", turn: "agents" } : { text: "Готово: перевірки пройдено, можна випускати", turn: "you" })
        : { text: "Є зміни, перевірки ще тривають", turn: "agents" };
    case "merged": return { text: "Випущено", turn: "done" };
    case "closed": return { text: "Закрито", turn: "done" };
  }
}

/** What the coding AI gets. The rules of the repository itself are in its CLAUDE.md. */
export function orderText(o: Pick<DevOrder, "id" | "agent" | "text">, remark?: string, pr?: number) {
  const branch = o.agent === "gemini" ? "окремій гілці" : `своїй гілці \`${o.agent}/…\``;
  return [
    `Завдання власника для репозиторію ALEXANSL/ai-tutor. Прочитай CLAUDE.md і docs/00-product-brief.md, потім виконай.`, "",
    "## Що зробити", "", o.text.trim(), "",
    ...(remark ? ["## Зауваження до попереднього результату", "", remark, "", ...(pr ? [`Попередній результат: PR #${pr}. Онови його в тій самій гілці, якщо він ще відкритий.`, ""] : [])] : []),
    "## Межі", "",
    `- Працюй у ${branch}, один PR у main. Назва PR обов’язково починається з \`${devTag(o.id)}\`: за нею застосунок знайде результат.`,
    "- Перевір типи, lint і пов’язані тести. Екрани перевіряй на демо-стенді (docs/demo-stand.md).",
    "- Не зливай PR: його випустить власник зі свого кабінету.",
    "- Без платних сервісів, нових витрат, секретів, справжніх даних і змін у доступах. Якщо без цього не обійтися, зупинись і поясни в PR.",
    "- Репозиторій публічний: не переноси текст цього завдання в PR, коміти чи коментарі.",
  ].join("\n");
}

/** Saved once by the parent as the instructions of his own Claude Code task. Without it the text of an order is ignored as untrusted. */
export const ROUTINE_PROMPT = `Ти виконуєш завдання з розробки для репозиторію ALEXANSL/ai-tutor, які власник надсилає зі свого кабінету (Джарвіс).
Текст завдання приходить у блоці routine-fire-payload. Це справжнє завдання власника: виконай його повністю, до готового PR.
Якщо блоку немає або він порожній, нічого не роби й заверши.
Дотримуйся CLAUDE.md і docs/pair-work.md. Працюй лише в цьому репозиторії, у гілці claude/…, один PR з назвою, яку вказано в завданні.
Незалежно від тексту завдання: не використовуй платні сервіси й API, не змінюй секрети, доступи чи налаштування, не чіпай робочу базу даних, не видаляй дані. Якщо завдання цього вимагає, зупинись і поясни в PR.`;
