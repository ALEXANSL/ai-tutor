"use client";
import { useEffect, useRef, useState } from "react";
import type { VoiceTurn } from "@/lib/voice";
import { lastKnown, mergeHistory, readDraft, saveDraft, turnState, withTurn, type DialogueApi, type DialogueDraft, type DialogueMessage, type Place, type SentTurn } from "@/lib/lesson-hub/dialogue";

/** `changed` and `no_topic` end the conversation on this screen; `unavailable` can be tried again. */
export type DialogueStatus = "loading" | "ready" | "unavailable" | "changed" | "no_topic";
/** budget: like lost, but another try today will not help. failed: the same question may be sent again free of a second answer. lost: it arrived, the answer did not. */
export type SendPhase = "idle" | "sending" | "checking" | "failed" | "lost" | "budget";
const RECHECK_MS = [3_000, 6_000, 12_000];

export function useDialogue(api: DialogueApi, draftKey: string, place: Place) {
  const [status, setStatus] = useState<DialogueStatus>("loading");
  const [messages, setMessages] = useState<DialogueMessage[]>([]);
  /** How much of the conversation was there before this visit. */
  const [openedWith, setOpenedWith] = useState<string | null>(null);
  const [draft, setDraft] = useState<DialogueDraft>(() => readDraft(draftKey));
  const [phase, setPhase] = useState<SendPhase>(() => draft.sent ? "checking" : "idle");
  const [ended, setEnded] = useState(false);
  const alive = useRef(true), shown = useRef(messages), current = useRef(draft), opened = useRef(false);
  const timers = useRef(new Set<() => void>());

  function show(next: DialogueMessage[]) { shown.current = next; setMessages(next); }
  function keep(change: Partial<DialogueDraft>) {
    current.current = { ...current.current, ...change };
    saveDraft(draftKey, current.current); setDraft(current.current);
  }
  const wait = (ms: number) => new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); timers.current.delete(done); resolve(); };
    const timer = setTimeout(done, ms); timers.current.add(done);
  });

  async function read(): Promise<DialogueMessage[] | null> {
    const reply = await api.history().catch(() => ({ status: "unavailable" }) as const);
    if (!alive.current) return null;
    if (reply.status !== "ok") { refuse(reply.status); return null; }
    const next = mergeHistory(shown.current, reply.messages);
    if (!opened.current) { opened.current = true; setOpenedWith(next.at(-1)?.id ?? null); }
    show(next); setStatus("ready");
    return next;
  }
  /** Access is checked on the server each time: without it nothing stays on the screen. */
  function refuse(reason: "unavailable" | "content_changed" | "no_topic") {
    if (reason !== "content_changed") show([]);
    setStatus(reason === "content_changed" ? "changed" : reason);
  }
  const finish = () => { keep({ sent: null }); setPhase("idle"); };

  /** After an update the slide numbers may differ, so the question is hers to send again. */
  const stop = (sent: SentTurn, next: "failed" | "lost" | "budget") => sent.contentVersion === place.contentVersion ? setPhase(next) : takeBack();

  /** Looks for the answer in the history instead of asking (and paying) again. */
  async function check(sent: SentTurn, received: boolean) {
    setPhase("checking");
    for (const delay of [0, ...RECHECK_MS]) {
      if (delay) await wait(delay);
      if (!alive.current || current.current.sent?.turnId !== sent.turnId) return;
      const latest = await read();
      if (!alive.current || current.current.sent?.turnId !== sent.turnId) return;
      if (!latest) return stop(sent, "failed");
      const state = turnState(sent, latest);
      if (state === "answered") return finish();
      if (state === "absent" && !received) return stop(sent, "failed");
    }
    stop(sent, "lost");
  }
  async function deliver(sent: SentTurn) {
    setPhase("sending");
    const reply = await api.ask({ turnId: sent.turnId, text: sent.text, slide: sent.slide }).catch(() => ({ status: "unavailable" }) as const);
    if (!alive.current) return;
    if (reply.status === "ok") {
      show(withTurn(shown.current, sent.text, reply.message));
      if (reply.endConversation) setEnded(true);
      return finish();
    }
    if (reply.status === "already_received") return check(sent, true);
    if (reply.status === "not_answered") return stop(sent, reply.reason ?? "lost");
    if (reply.status === "unavailable") return check(sent, false);
    // Refused before anything was sent on: the words go back to the field.
    refuse(reply.status); takeBack();
  }
  function send(text: string, fromField: boolean) {
    const question = text.trim();
    if (!question || status !== "ready" || current.current.sent) return false;
    const sent = { turnId: crypto.randomUUID(), text: question, slide: place.slide, contentVersion: place.contentVersion, after: lastKnown(shown.current) };
    keep({ sent, ...(fromField ? { text: "" } : {}) }); setEnded(false);
    void deliver(sent);
    return true;
  }
  function retry() {
    const sent = current.current.sent;
    if (!sent || (phase !== "failed" && phase !== "lost" && phase !== "budget")) return;
    if (phase === "failed") return void deliver(sent);
    const again = { ...sent, turnId: crypto.randomUUID(), after: lastKnown(shown.current) };
    keep({ sent: again }); void deliver(again);
  }
  function takeBack() {
    const { sent, text } = current.current;
    if (sent) keep({ sent: null, text: text.trim() ? `${sent.text}\n${text}` : sent.text });
    setPhase("idle");
  }

  async function open() {
    const sent = current.current.sent;
    if (sent) return check(sent, false);
    await read();
  }
  const first = useRef(open);
  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    void first.current();
    return () => { alive.current = false; [...pending].forEach(done => done()); };
  }, []);

  function heard(turn: VoiceTurn) {
    show(withTurn(shown.current, turn.text, turn.message, turn.audio));
    setEnded(!!turn.endConversation);
  }
  /** The voice stopped with a phrase on its way: its answer may still join the history, silently. */
  async function voiceUnfinished(code: string) {
    if (code === "voice_content_changed") return refuse("content_changed");
    const known = lastKnown(shown.current);
    for (const delay of code === "voice_duplicate" ? [0] : RECHECK_MS) {
      if (delay) await wait(delay);
      if (!alive.current) return;
      const latest = await read();
      if (!latest || latest.at(-1)?.author === "ai" && lastKnown(latest) !== known) return;
    }
  }
  return { status, messages, openedWith, draft: draft.text, sent: draft.sent, phase, ended, setText: (text: string) => keep({ text }),
    send, retry, takeBack, reload: () => { setStatus("loading"); void open(); }, heard, voiceUnfinished };
}
