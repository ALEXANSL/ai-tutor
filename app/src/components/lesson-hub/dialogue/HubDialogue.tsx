"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { LibraryReadingLink } from "@/components/library/LibraryReadingLink";
import { LessonText } from "@/components/shared/LessonText";
import { playSingleAudio, stopCurrentlyPlaying } from "@/components/shared/singleAudioPlayback";
import { VoiceConversation } from "@/components/voice/VoiceConversation";
import { MAX_LESSON_QUESTION_CHARS } from "@/lib/lesson-chat";
import type { DeckTarget } from "@/lib/lesson-hub/contracts";
import { answerSteps, type DialogueApi, type DialogueMessage } from "@/lib/lesson-hub/dialogue";
import { useDialogue } from "./useDialogue";

const HELP = [
  { icon: "💡", label: "Поясни простіше", ask: "Поясни цей слайд простіше" },
  { icon: "🌍", label: "Наведи приклад", ask: "Наведи приклад із життя до цього слайда" },
  { icon: "❓", label: "Запитай мене", ask: "Постав мені одне запитання за цим слайдом" },
  { icon: "🔁", label: "Повтори головне", ask: "Повтори коротко головне з цього слайда" },
];
const main = "min-h-12 rounded-full bg-primary px-6 font-bold text-white disabled:opacity-60", quiet = "min-h-12 rounded-full border-2 border-line bg-surface px-5 font-bold disabled:opacity-60";
const noSubscription = () => () => {};

export interface HubDialogueProps {
  target: DeckTarget; contentVersion: string; heading: string | null; api: DialogueApi;
  /** Opaque, one per viewer and lesson; stays the same when the lesson text is updated. */
  draftKey: string;
}
/** Typed and spoken conversation about the slide she stopped at. Another slide or lesson version is a new screen with the same history. */
export function HubDialogue(props: HubDialogueProps) {
  // The draft lives in the browser only.
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  return inBrowser ? <Dialogue key={JSON.stringify([props.target, props.contentVersion, props.draftKey])} {...props} /> : null;
}

function Answer({ message, stepwise }: { message: DialogueMessage; stepwise: boolean }) {
  const [steps] = useState(() => stepwise ? answerSteps(message.content) : [message.content]);
  const [open, setOpen] = useState(1);
  return <>
    <LessonText text={steps.slice(0, open).join("\n\n")} reflow />
    {open < steps.length && <button type="button" onClick={() => setOpen(open + 1)} className="mt-2 min-h-12 rounded-full bg-voice/20 px-5 font-bold">Далі ↓ <span className="text-sm font-normal">крок {open} з {steps.length}</span></button>}
    {message.libraryLink && <LibraryReadingLink link={message.libraryLink} />}
  </>;
}

function Dialogue({ target, contentVersion, heading, api, draftKey }: HubDialogueProps) {
  const talk = useDialogue(api, draftKey, { slide: target.slide, contentVersion });
  const { messages, phase, sent, status } = talk;
  const [mode, setMode] = useState<"text" | "voice">("text");
  const [voiceActive, setVoiceActive] = useState(false);
  const [wholeHistory, setWholeHistory] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  /** She scrolled away from the end: the newest message at that moment. */
  const [above, setAbove] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null), atEnd = useRef(true), newest = useRef<HTMLDivElement>(null);
  const busy = phase === "sending" || phase === "checking";

  // From the last visit only the final exchange stays open; the rest is one press away.
  const before = messages.findIndex(message => message.id === talk.openedWith) + 1;
  const recent = Math.max(0, messages.slice(0, before).findLastIndex(message => message.author === "child"));
  // A question found in the history while its answer is awaited is already shown as the one on its way.
  const echo = sent ? messages.slice(messages.findIndex(message => message.id === sent.after) + 1).find(message => message.author === "child" && message.content.trim() === sent.text)?.id : undefined;
  const visible = (wholeHistory ? messages : messages.slice(recent)).filter(message => message.id !== echo);
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    const box = list.current;
    // She may be reading above: then the new answer waits behind a button.
    if (box && atEnd.current) box.scrollTop = Math.max(0, (newest.current?.offsetTop ?? box.scrollHeight) - 12);
  }, [lastId, sent, phase]);
  const unseen = !sent && above !== null && above !== lastId;
  const follow = () => { atEnd.current = true; setAbove(null); };
  function toNewest() { follow(); if (list.current) list.current.scrollTop = Math.max(0, (newest.current?.offsetTop ?? 0) - 12); }
  useEffect(() => () => stopCurrentlyPlaying(), []);

  function listen(message: DialogueMessage) {
    if (playing === message.id) return stopCurrentlyPlaying();
    if (!message.audio) return;
    if (playSingleAudio(new Audio(`data:${message.audio.mimeType};base64,${message.audio.audioBase64}`), () => setPlaying(now => now === message.id ? null : now))) setPlaying(message.id);
  }
  function choose(next: "text" | "voice") { if (next !== mode) { stopCurrentlyPlaying(); setVoiceActive(false); setMode(next); } }
  function send(text: string, fromField: boolean) { stopCurrentlyPlaying(); follow(); talk.send(text, fromField); }

  if (status === "changed") return <div role="status" className="space-y-4 rounded-3xl bg-surface p-5"><p className="font-bold">Цей урок щойно оновили. Відкрий його ще раз, твій текст збережеться.</p><button type="button" onClick={() => window.location.reload()} className={main}>Оновити</button></div>;
  if (status === "no_topic") return <p role="status" className="rounded-3xl bg-surface p-5 font-bold">Для цього уроку розмови з репетитором поки немає.</p>;

  return <div className="space-y-3">
    <div className="flex items-center gap-3 rounded-3xl bg-voice/15 p-3 sm:p-4">
      <Vohnyk mood={busy ? "think" : messages.length ? "calm" : "wink"} sparks={false} className="h-14 w-14 flex-none" />
      <p className="min-w-0"><span className="block text-sm font-bold text-muted">Говоримо про слайд {target.slide + 1}</span>{heading && <strong className="line-clamp-2 break-words">{heading}</strong>}</p>
    </div>

    {status === "loading" && <p role="status" className="p-3 font-bold">Відкриваю розмову…</p>}
    {status === "unavailable" && <div role="alert" className="space-y-3 rounded-3xl bg-surface p-5"><p className="font-bold">Не вдалося відкрити розмову. Перевір інтернет і спробуй ще раз.{sent && " Твоє запитання збережено."}</p><button type="button" onClick={talk.reload} className={main}>Спробувати ще раз</button></div>}

    {(status === "ready" || (status === "loading" && sent)) && (visible.length > 0 || sent) && <div className="relative">
      <div ref={list} tabIndex={0} role="log" aria-label="Розмова з репетитором" onScroll={event => { const box = event.currentTarget; atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80; setAbove(now => atEnd.current ? null : now ?? lastId ?? null); }}
        className="relative max-h-[40dvh] sm:max-h-[48dvh] landscape:max-h-[34dvh] space-y-3 overflow-y-auto rounded-3xl border-2 border-line bg-surface p-3 sm:p-4">
        {recent > 0 && !wholeHistory && <button type="button" onClick={() => { atEnd.current = false; setWholeHistory(true); }} className="min-h-12 w-full rounded-2xl bg-surface-alt px-4 font-bold">Показати попередню розмову</button>}
        {visible.map((message, i) => {
          const mine = message.author === "child";
          // The newest exchange starts with her question, or with the answer when it has none.
          const start = !sent && (mine ? i === visible.length - 2 : i === visible.length - 1 && visible[i - 1]?.author !== "child");
          return <div key={message.id} ref={start ? newest : undefined} className={mine ? "ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md bg-primary/15 px-4 py-3" : "max-w-full rounded-3xl rounded-bl-md bg-surface-alt px-4 py-3 sm:max-w-[92%]"}>
            <span className="sr-only">{mine ? "Ти: " : "Репетитор: "}</span>
            {mine ? <p className="break-words whitespace-pre-line">{message.content}</p> : <div className="break-words"><Answer message={message} stepwise={messages.indexOf(message) >= before} /></div>}
            {message.audio && !voiceActive && <button type="button" onClick={() => listen(message)} className="mt-2 min-h-12 rounded-full border-2 border-line px-4 font-bold">{playing === message.id ? "⏹ Зупинити" : "🔊 Послухати ще раз"}</button>}
          </div>;
        })}
        {sent && <div ref={newest} className="space-y-3">
          <p className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md bg-primary/15 px-4 py-3 break-words whitespace-pre-line"><span className="sr-only">Ти: </span>{sent.slide !== target.slide && <span className="block text-sm font-bold text-muted">Про слайд {sent.slide + 1}</span>}{sent.text}</p>
          {busy ? <p className="px-2 font-bold text-muted">{phase === "sending" ? "Вогник обмірковує відповідь…" : "Шукаю відповідь…"}</p>
            : <div className="space-y-3 rounded-2xl bg-sun/25 p-4"><p className="font-bold">{phase === "budget" ? "Репетитор зараз відпочиває. Запитання збережене, спробуй пізніше або спитай тата." : phase === "lost" ? "Запитання дійшло, а відповідь загубилася." : "Запитання не надіслано. Воно збережене."}</p>
              <div className="flex flex-wrap gap-2"><button type="button" onClick={talk.retry} className={main}>{phase !== "failed" ? "Запитати ще раз" : "Надіслати ще раз"}</button><button type="button" onClick={() => { talk.takeBack(); choose("text"); }} className={quiet}>Змінити текст</button></div></div>}
        </div>}
      </div>
      {unseen && <button type="button" onClick={toNewest} className="absolute bottom-3 left-1/2 min-h-12 -translate-x-1/2 rounded-full bg-voice px-5 font-bold text-white shadow-lg">↓ Нова відповідь</button>}
    </div>}

    {status === "ready" && <>
      <div role="group" aria-label="Як говорити з репетитором" className="grid grid-cols-2 gap-2 rounded-full bg-surface-alt p-1">
        {([["text", "✍️ Написати"], ["voice", "🎙 Поговорити"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value} onClick={() => choose(value)} className={"min-h-12 rounded-full px-3 font-bold " + (mode === value ? "bg-surface shadow" : "text-muted")}>{label}</button>)}
      </div>
      {mode === "text" ? <>
        {!talk.ended && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{HELP.map(card => <button key={card.label} type="button" disabled={!!sent} onClick={() => send(card.ask, false)} className="flex min-h-14 items-center gap-2 rounded-2xl border-2 border-line bg-surface px-3 py-2 text-left font-bold transition active:scale-[0.98] disabled:opacity-60"><span aria-hidden="true" className="text-2xl">{card.icon}</span>{card.label}</button>)}</div>}
        <form onSubmit={event => { event.preventDefault(); send(talk.draft, true); }} className="flex items-end gap-2 rounded-3xl border-2 border-line bg-surface p-2">
          <textarea aria-label="Твоє запитання" value={talk.draft} rows={2} maxLength={MAX_LESSON_QUESTION_CHARS} placeholder="Що незрозуміло?" onChange={event => talk.setText(event.target.value)}
            onKeyDown={event => {
              // On a touch keyboard Enter is the only way to start a new line.
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || window.matchMedia?.("(pointer: coarse)").matches) return;
              event.preventDefault(); send(talk.draft, true);
            }} className="max-h-48 min-w-0 flex-1 resize-none [field-sizing:content] rounded-2xl bg-transparent p-3" />
          <button type="submit" disabled={!!sent || !talk.draft.trim()} className={main}>Надіслати</button>
        </form>
      </> : <fieldset disabled={!!sent} className="min-w-0"><legend className="sr-only">Голосова розмова</legend>
        <VoiceConversation hub target={{ ...target, contentVersion }} onActiveChange={setVoiceActive} onTurn={turn => { follow(); talk.heard(turn); }} onUnfinished={code => void talk.voiceUnfinished(code)} />
      </fieldset>}
    </>}
  </div>;
}
