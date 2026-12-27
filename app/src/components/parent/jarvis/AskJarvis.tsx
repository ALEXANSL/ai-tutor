"use client";
import Link from "next/link";
import { useActionState, useState, startTransition } from "react";
import { createBrainstormAction, type CreateState } from "@/app/actions/brainstorm";
import { makeNewsIssueNow } from "@/app/actions/youtube";
import { parentButton } from "@/app/parent/ui";
import { PendingButton } from "@/components/parent/PendingButton";
import { SectionIcon } from "@/components/parent/SectionIcon";
import { NEWS_ISSUE_ESTIMATE_USD } from "@/lib/ai-news";
import { DEFAULT_ROUNDS, clampRounds, roundsLabel } from "@/lib/brainstorm";
import { FRAGMENT_LABEL } from "@/lib/brainstorm-search";
import type { DevAgent } from "@/lib/jarvis-dev";
import { forAdults, intentOf, type Intent, type Subject } from "@/lib/jarvis-task";
import { Composer, joined } from "./Composer";
import { useJarvisName } from "./Name";
import { findCommand } from "@/lib/jarvis-controls";
import { AssistantControls, CommandPreview } from "./AssistantControls";
import { JarvisAvatar } from "./JarvisFace";
import { RoundsPicker } from "./RoundsPicker";
import { DevMaker } from "./DevMaker";
import { TaskMaker } from "./TaskMaker";
import { useStored } from "./useStored";
import { useDictation } from "./useVoice";

const money = (usd: number) => `$${usd.toFixed(2).replace(".", ",")}`;
const idle: CreateState = { status: "idle" };

/** Where the wish goes. The colours are those of the studios themselves (core-navigation.ts). */
const PLACES: { key: Intent; section: string; color: string; name: string; ask: string }[] = [
  { key: "talk", section: "brainstorm", color: "#FFC53D", name: "Обговорити", ask: "Ідея, питання чи завдання" },
  { key: "lesson", section: "studio", color: "#FF7A50", name: "Урок", ask: "Наприклад: урок про дроби з математики" },
  { key: "course", section: "course-studio", color: "#7C6CF0", name: "Курс", ask: "Наприклад: курс з 6 уроків про космос" },
  { key: "series", section: "scenario-studio", color: "#C0662E", name: "Серія відео", ask: "Наприклад: мультфільм про динозаврів на 5 серій" },
  { key: "youtube", section: "youtube-studio", color: "#E5487D", name: "YouTube", ask: "Вибери дію нижче" },
  { key: "dev", section: "dev", color: "#2F6FED", name: "Розробка", ask: "Наприклад: додай на сторінку курсів фільтр за віком" },
];

/** The first thing on the parent's home: say it in words or pick a studio, and JARVIS does the rest. */
export function AskJarvis({ subjects = [], coders, status }: { subjects?: readonly Subject[]; coders?: Record<DevAgent, boolean>; status?: string }) {
  const [state, create, pending] = useActionState(createBrainstormAction, idle);
  const assistantName = useJarvisName();
  const [text, setText] = useState("");
  const [stored, setStored] = useStored("jarvis-rounds");
  const rounds = stored ? clampRounds(stored) : DEFAULT_ROUNDS;
  const voice = useDictation(said => setText(t => joined(t, said)));
  // The parent's own tap wins over the guess from his words.
  const [picked, setPicked] = useState<Intent | null>(null);
  const [adult, setAdult] = useState<boolean | null>(null);
  const place = PLACES.find(p => p.key === (picked ?? intentOf(text)))!;
  const command = picked === null ? findCommand(text, assistantName) : undefined;
  const guessed = picked === null && place.key !== "talk";
  const send = (earlier?: string | null, discuss = false) => {
    if (command) return;
    const form = new FormData();
    form.set("question", text);
    form.set("rounds", String(rounds));
    form.set("library", "on");
    // `null`: the parent said it is a separate case. Not chosen yet: Jarvis looks for the earlier discussion himself.
    if (earlier) form.set("from", earlier); else if (earlier === undefined) form.set("recall", "on");
    // A question about what was decided is answered from memory first, until the parent asks to discuss it.
    if (earlier === undefined && !discuss) form.set("remember", "on");
    startTransition(() => create(form));
  };
  return (
    <section aria-label={assistantName} className="mb-4 overflow-hidden rounded-3xl bg-[#111c3a] p-2 text-white">
      <div className="flex items-center gap-4 px-3 pt-3 pb-4">
        <AssistantControls>
          <JarvisAvatar mood={pending ? "thinking" : voice.listening ? "listening" : "idle"} className="size-20" />
        </AssistantControls>
        <div className="min-w-0">
          <Link className="inline-flex min-h-11 items-center text-sm text-[#b9c8ee] underline [overflow-wrap:anywhere]" href="/parent/settings#assistant-name" aria-label={`Змінити ім’я асистента: ${assistantName}`}>{assistantName}</Link>
          <h2 className="text-[22px] leading-tight font-bold">Що робимо?</h2>
          {status && <p className="mt-1 text-[14px] text-[#b9c8ee]">{status}</p>}
        </div>
      </div>
      <div className="rounded-2xl bg-p-surface p-3.5 text-p-text">
      <Composer text={text} onText={setText} onSend={() => send()} sending={pending} placeholder={place.ask} voice={voice} noSend={!!command || place.key !== "talk"} />
      {command ? <div className="mt-3">
        {!voice.listening && <CommandPreview command={command} close={() => setText("")} />}
        <button type="button" className="min-h-11 text-sm font-bold" onClick={() => setPicked("talk")}>Це тема для обговорення</button>
      </div> : <>
      <div role="group" aria-label="Куди це" className="mt-3 flex flex-wrap gap-2">
        {PLACES.map(p => <button key={p.key} type="button" aria-pressed={p === place} disabled={pending} onClick={() => setPicked(p.key)}
          className={`inline-flex min-h-11 items-center gap-2 rounded-full border-2 py-1 pr-4 pl-1.5 text-[14px] font-bold ${p === place ? "" : "border-p-line"}`}
          style={p === place ? { borderColor: p.color, background: `color-mix(in srgb, ${p.color} 15%, var(--p-surface))` } : undefined}>
          <SectionIcon section={p.section} color={p.color} className="size-8" />{p.name}
        </button>)}
      </div>
      {guessed && <p role="status" className="mt-2 text-[13px] text-p-muted">Зрозумів так: {place.name}. Якщо ні, вибери інше.</p>}
      {(place.key === "lesson" || place.key === "course" || place.key === "series") && <div className="mt-4 border-t border-p-line pt-4">
        <TaskMaker key={place.key} kind={place.key === "course" && (adult ?? forAdults(text)) ? "adult" : place.key} onKind={kind => setAdult(kind === "adult")} text={text} subjects={subjects}
          onCreated={() => { setPicked(place.key); setText(""); }} />
      </div>}
      {place.key === "youtube" && <div className="mt-4 space-y-3 border-t border-p-line pt-4">
        <form action={makeNewsIssueNow}><PendingButton className={`${parentButton} min-h-12`} pending="Запускаю…">Зробити випуск новин ШІ, ≈ ${NEWS_ISSUE_ESTIMATE_USD}</PendingButton></form>
        <p className="text-[13px] text-p-muted">Новини за 7 днів для каналу AI-TUTOR EDU. Шортси з уроків команда вирізає сама.</p>
        <Link href="/parent/youtube" className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">Черга, шортси й плейлисти →</Link>
      </div>}
      {place.key === "dev" && <div className="mt-4 border-t border-p-line pt-4"><DevMaker text={text} coders={coders} onSent={() => { setPicked("dev"); setText(""); }} /></div>}
      {place.key === "talk" && <>
      {pending && <p role="status" className="mt-2 text-[13px] font-semibold">Дивлюся, що ми вже обговорювали…</p>}
      {/* Found for these exact words: after an edit the earlier discussions are looked for again. */}
      {state.status === "choose" && !pending && state.question === text.trim() && <div role="group" aria-labelledby="ask-which" className="mt-3 space-y-2">
        <p id="ask-which" role="status" className="text-[15px] font-bold">Яку розмову продовжуємо?</p>
        {state.choices.map(c => <button key={c.id} type="button" onClick={() => send(c.id)} className="block w-full rounded-xl border border-p-line px-4 py-3 text-left">
          <b className="block text-[15px] wrap-anywhere">{c.title}</b>
          <span className="block text-[13px] text-p-muted wrap-anywhere">{new Date(c.at).toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}{c.gist && c.gist !== c.title ? ` · ${c.gist}` : ""}</span>
        </button>)}
        <button type="button" onClick={() => send(null)} className="min-h-11 w-full rounded-xl border border-p-line px-4 text-left text-[15px] font-bold">Це окрема справа</button>
      </div>}
      {state.status === "remembered" && !pending && state.question === text.trim() && <section aria-labelledby="remembered" className="mt-3 space-y-2">
        <p id="remembered" role="status" className="text-[15px] font-bold">{state.found.length ? "Ось що я пам’ятаю:" : "Не пам’ятаю такого."}</p>
        {state.found.map((f, i) => <Link key={i} href={`/parent/brainstorm/${f.id}`} className="block rounded-xl border border-p-line px-4 py-3">
          <span className="block text-[15px] wrap-anywhere">{f.text}</span>
          <span className="block text-[13px] text-p-muted wrap-anywhere">{f.kind === "talk" ? "Розмова" : FRAGMENT_LABEL[f.kind]} · {new Date(f.at).toLocaleDateString("uk-UA", { day: "numeric", month: "long" })} · {f.title}</span>
        </Link>)}
        <button type="button" onClick={() => send(undefined, true)} className="min-h-11 w-full rounded-xl border border-p-line px-4 text-left text-[15px] font-bold">Обговорити це з трьома ШІ</button>
      </section>}
      {state.status === "error" && state.message && <p role="alert" className="mt-2 text-[13px] font-bold text-p-danger">{state.message}</p>}
      <div className="mt-3"><RoundsPicker value={rounds} onChange={n => setStored(String(n))} /></div>
      <p className="mt-2 text-[13px] text-p-muted">
        Claude, ChatGPT і Gemini обговорять це й зупиняться, щойно дійдуть згоди або мине {roundsLabel(rounds)}: приблизно до {money(rounds * 0.25)}. Сторінку можна закрити.{" "}
        <Link href="/parent/brainstorm?new=1#new" className="inline-flex min-h-11 items-center font-bold text-p-primary">З файлами або приватно →</Link>
      </p>
      </>}
      </>}
      </div>
    </section>
  );
}
