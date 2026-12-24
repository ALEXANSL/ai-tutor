import type { VoiceTurn } from "@/lib/voice";
import type { DeckTarget } from "./contracts";

/** Child Hub T13/T14: the conversation about one slide. Typed and spoken turns share one history (T12). */
export type DialogueMessage = VoiceTurn["message"] & { audio?: VoiceTurn["audio"] };
/** What the voice routes accept for a narrated presentation. */
export type DeckVoiceTarget = DeckTarget & { contentVersion: string };
type Refusal = { status: "unavailable" | "content_changed" | "no_topic" };
export type HistoryReply = { status: "ok"; messages: DialogueMessage[] } | Refusal;
export type AskReply = { status: "ok"; message: DialogueMessage; endConversation?: boolean } | { status: "already_received" } | { status: "not_answered"; reason?: "budget" } | Refusal;
export interface DialogueApi {
  history(): Promise<HistoryReply>;
  /** The same `turnId` again never costs a second answer. `slide`: where the question was asked, not where she is now. */
  ask(turn: { turnId: string; text: string; slide: number }): Promise<AskReply>;
}

/** What a question is about: "this slide" must mean the same slide when it is sent again later. */
export interface Place { slide: number; contentVersion: string }
/** A question on its way. `after`: the last message known when it was sent, so that an older identical question is not taken for it. */
export interface SentTurn extends Place { turnId: string; text: string; after: string | null }
export interface DialogueDraft { text: string; sent: SentTurn | null }

const LOCAL = "local:";
const time = (message: DialogueMessage) => Date.parse(message.createdAt) || 0;
const same = (a: string, b: string) => a.trim() === b.trim();

/** The server names only the reply; the question gets its own id when the history is read again. */
export function withTurn(messages: DialogueMessage[], text: string, reply: DialogueMessage, audio: VoiceTurn["audio"] = null): DialogueMessage[] {
  if (messages.some(message => message.id === reply.id)) return messages;
  return [...messages, ...(text ? [{ id: LOCAL + reply.id, author: "child" as const, content: text, createdAt: reply.createdAt }] : []), audio ? { ...reply, audio } : reply];
}

/** The server's latest messages win. Kept from the screen: what is older than them, and a turn that finished while they were being read. */
export function mergeHistory(shown: DialogueMessage[], latest: DialogueMessage[]): DialogueMessage[] {
  if (!latest.length) return [];
  const first = time(latest[0]!), last = time(latest.at(-1)!), ids = new Set(latest.map(message => message.id));
  const audio = new Map(shown.flatMap(message => message.audio ? [[message.id, message.audio]] : []));
  const rest = shown.filter(message => !ids.has(message.id));
  return [
    ...rest.filter(message => time(message) < first && !message.id.startsWith(LOCAL)),
    ...latest.map(message => audio.has(message.id) ? { ...message, audio: audio.get(message.id) } : message),
    ...rest.filter(message => time(message) > last),
  ];
}

export const lastKnown = (messages: DialogueMessage[]) => messages.findLast(message => !message.id.startsWith(LOCAL))?.id ?? null;

/** Did the question reach the conversation, and has it been answered? */
export function turnState(sent: SentTurn, messages: DialogueMessage[]): "absent" | "waiting" | "answered" {
  const later = messages.slice(messages.findIndex(message => message.id === sent.after) + 1);
  const asked = later.findIndex(message => message.author === "child" && same(message.content, sent.text));
  if (asked < 0) return "absent";
  return later.slice(asked + 1).some(message => message.author === "ai") ? "answered" : "waiting";
}

/** A long answer is read step by step. It is cut only between paragraphs, never inside a formula or a code block. */
export function answerSteps(text: string, whole = 700, step = 450): string[] {
  if (text.length <= whole) return [text];
  const steps: string[] = [];
  const open = (part: string) => (part.match(/```/g)?.length ?? 0) % 2 === 1 || (part.match(/\$\$/g)?.length ?? 0) % 2 === 1 || (part.match(/\\\[/g)?.length ?? 0) > (part.match(/\\\]/g)?.length ?? 0);
  for (const paragraph of text.split(/\n[ \t]*\n/)) {
    const last = steps.at(-1);
    const heading = last?.split("\n").at(-1)?.startsWith("#");
    if (last !== undefined && (open(last) || heading || last.length + paragraph.length <= step)) steps[steps.length - 1] = `${last}\n\n${paragraph}`;
    else steps.push(paragraph);
  }
  return steps;
}

const EMPTY: DialogueDraft = { text: "", sent: null };
const storageKey = (key: string) => `lesson-hub-draft:${key}`;
/** Only for this tab. `key` is opaque and belongs to one viewer and one lesson. */
export function readDraft(key: string): DialogueDraft {
  try {
    const raw = JSON.parse(sessionStorage.getItem(storageKey(key)) ?? "null") as Partial<DialogueDraft> | null;
    const sent = raw?.sent;
    const whole = sent && typeof sent.turnId === "string" && typeof sent.text === "string" && Number.isInteger(sent.slide) && typeof sent.contentVersion === "string";
    return {
      text: typeof raw?.text === "string" ? raw.text : "",
      sent: whole ? { turnId: sent.turnId, text: sent.text, slide: sent.slide, contentVersion: sent.contentVersion, after: typeof sent.after === "string" ? sent.after : null } : null,
    };
  } catch { return EMPTY; }
}
export function saveDraft(key: string, draft: DialogueDraft) {
  try {
    if (draft.text || draft.sent) sessionStorage.setItem(storageKey(key), JSON.stringify(draft));
    else sessionStorage.removeItem(storageKey(key));
  } catch { /* Private mode: the draft lives as long as the screen. */ }
}
