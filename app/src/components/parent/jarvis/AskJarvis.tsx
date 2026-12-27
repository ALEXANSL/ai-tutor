"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { rememberVoice } from "@/app/actions/mia-archive";
import { appendNote, noteFrom } from "@/lib/voice-fields";
import { VoiceArchive } from "./VoiceArchive";
import { useCallback, useActionState, useEffect, useRef, useState, startTransition } from "react";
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
import { commands, findCommand } from "@/lib/jarvis-controls";
import { applyTheme } from "@/components/ThemeToggle";
import { converse, type Turn } from "@/lib/mia-dialogue";
import { channelReport } from "@/app/actions/mia-report";
import { JarvisAvatar } from "./JarvisFace";
import { RoundsPicker } from "./RoundsPicker";
import { DevMaker } from "./DevMaker";
import { TaskMaker } from "./TaskMaker";
import { useStored } from "./useStored";
import { useDictation, useSpeech } from "./useVoice";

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

const button = "min-h-11 rounded-xl border border-p-line px-3 text-sm font-bold";
const primary = "flex min-h-12 items-center justify-center rounded-xl bg-p-primary px-4 font-bold text-white";

function CommandPreview({ command, close }: { command: (typeof commands)[number]; close: () => void }) {
  function apply() {
    if ("href" in command) return;
    close();
    const action = command.action;
    if (action === "dark" || action === "light") applyTheme(action);
    else window.scrollTo({ top: action === "top" ? 0 : document.documentElement.scrollHeight });
  }

  return ("href" in command ? (
        <div className="grid gap-2">
          <Link href={command.href} prefetch={false} onClick={close} className={primary}>Відкрити тут · {command.label}</Link>
          <a href={command.href} target="_blank" rel="noopener noreferrer" onClick={close}
            className={button + " flex items-center justify-center"}>В іншій вкладці · зберегти поточну</a>
          <p className="text-xs text-p-muted">Є незбережені зміни? Вибери іншу вкладку.</p>
        </div>
      ) : <button type="button" className={primary + " w-full"} onClick={apply}>Застосувати · {command.label}</button>);
}


type Options = { subjects?: readonly Subject[]; coders?: Record<DevAgent, boolean>; status?: string; close?: () => void };

export function AskJarvis({ subjects, coders, status, close }: Options) {
  const name = useJarvisName();
  const [text, setText] = useState("");
  const [turn, setTurn] = useState<Turn>({ state: {}, reply: "Привіт! Як я можу допомогти?" });
  const [history, setHistory] = useState<string[]>([]);
  const [discussion, setDiscussion] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [aloud, setAloud] = useState(false);
  const request = useRef(0);
  const speech = useSpeech();
  const voice = useDictation(said => setText(t => joined(t, said)));
  const [hands, setHands] = useState(false);
  const [archiveError, setArchiveError] = useState(false);
  const session = useRef("");
  const running = useRef(false);
  const router = useRouter();
  const stop = useCallback(() => {
    running.current = false;
    request.current++;
    setHands(false);
    setBusy(false);
    voice.cancel();
    speech.stop();
  }, [voice.cancel, speech.stop]);
  useEffect(() => {
    const hide = () => { if (document.hidden && running.current) stop(); };
    document.addEventListener("visibilitychange", hide);
    return () => {
      running.current = false;
      request.current++;
      document.removeEventListener("visibilitychange", hide);
    };
  }, [stop]);

  function listen(previous: Turn) {
    if (!running.current || document.hidden) { stop(); return; }
    voice.listen(words => {
      if (!running.current) return;
      if (!words || /^(?:стоп|вимкни голосовий режим|закінчимо)[.!?]?$/iu.test(words)) { stop(); return; }
      void send(words, previous, true);
    });
  }

  async function send(words = text, previous = turn, spoken = false) {
    if (!words.trim() || (!spoken && (busy || voice.listening || running.current))) return;
    speech.stop();
    const id = ++request.current;
    const note = !previous.state.waiting && noteFrom(words);
    const confirm = spoken && /^(так|підтверджую|відкрий)[.!?]?$/iu.test(words);
    const destination = confirm && previous.command && "href" in previous.command ? previous.command.href : null;
    const review = confirm && previous.course && previous.draft;
    const next: Turn = destination ? { state: {}, reply: "Переходжу до розділу." }
      : review ? { ...previous, reply: "Відкриваю заповнене завдання." }
      : note ? { state: {}, reply: appendNote(note) }
      : converse(previous.state, words, name);
    if (spoken && !review && next.course) next.reply += " Відкрити заповнене завдання?";
    setHistory(prev => [...prev, previous.reply, words.trim()].slice(-12));
    setText("");
    if (next.read) {
      setBusy(true);
      try { next.reply += await channelReport(next.read); }
      catch { next.reply += "Не вдалося прочитати дані каналів."; }
      if (id !== request.current) return;
      setBusy(false);
      if (next.speak && !speech.available) next.reply += "\nУкраїнський голос на цьому пристрої недоступний.";
    }
    setDiscussion(words);
    setTurn(next);
    if (!spoken) {
      if (speech.available && (next.speak ?? aloud)) speech.say(next.reply);
      return;
    }
    if (!session.current) session.current = crypto.randomUUID();
    const saved = rememberVoice({ session: session.current, question: words, answer: next.reply })
      .catch(() => setArchiveError(true));
    const finish = (ok: boolean) => {
      if (id !== request.current || !running.current) return;
      if (!ok) { stop(); return; }
      if (destination) {
        stop();
        close?.();
        router.push(destination);
      } else if (review) {
        stop();
        setEditing(true);
      } else listen(next);
    };
    // Start playback immediately. Serialize the next turn behind this write.
    if (next.speak === false) void saved.then(() => finish(true));
    else speech.say(next.reply, ok => { void saved.then(() => finish(ok)); });
  }
  function reset() {
    session.current = "";
    setArchiveError(false);
    if (running.current) stop();
    request.current++;
    speech.stop();
    setBusy(false);
    setTurn({ state: {}, reply: "Про що поговоримо?" });
    setHistory([]);
    setText("");
  }
  if (editing) return <div>
    <button type="button" className={button} onClick={() => setEditing(false)}>← До розмови</button>
    <Editor subjects={subjects} coders={coders} initial={turn.command ? discussion : turn.draft ?? text} talk={!!turn.command} course={turn.course} />
  </div>;
  return <section aria-label={name} className="mb-4 rounded-3xl bg-[#111c3a] p-2 text-white">
    <div className="flex items-center gap-3 px-2 py-3">
      <JarvisAvatar greet={!!close} mood={voice.listening ? "listening" : speech.speaking ? "speaking" : busy ? "thinking" : "idle"}
        motion={speech.motion} className={close ? "size-28" : "size-20"} />
      <div className="min-w-0">
        {!close && <Link href="/parent/settings#assistant-name" className="wrap-anywhere font-bold underline">{name}</Link>}
        {status && <p className="text-sm text-[#b9c8ee]">{status}</p>}
        {speech.available && voice.available && <button type="button" aria-pressed={hands}
          className="block min-h-11 font-bold" disabled={!hands && (busy || voice.listening || !!text.trim())}
          onClick={() => {
            if (hands) { stop(); return; }
            running.current = true;
            setHands(true);
            listen(turn);
          }}>{hands ? "Завершити голосову розмову" : "Голосова розмова"}</button>}
        {!hands && speech.available && <button type="button" aria-pressed={aloud} className="block min-h-11 text-sm"
          onClick={() => { speech.stop(); setAloud(!aloud); }}>{aloud ? "Вголос ✓" : "Відповідати вголос"}</button>}
        {!hands && speech.speaking && <button type="button" className="min-h-11" onClick={speech.stop}>Зупинити</button>}
      </div>
    </div>
    <div className="rounded-2xl bg-p-surface p-3 text-p-text">
      {history.length > 0 && <details className="mb-2 text-sm text-p-muted">
        <summary className="cursor-pointer py-2">Попередні репліки</summary>
        {history.map((line, i) => <p className="mb-2 wrap-anywhere" key={i}>{i % 2 ? "Ти" : name} · {line}</p>)}
      </details>}
      <p role="status" className="mb-3 whitespace-pre-line wrap-anywhere">{busy ? "Звіряю записи майстерні…" : turn.reply}</p>
      {!hands && !busy && !voice.listening && turn.command && <><CommandPreview command={turn.command} close={close ?? reset} />
        <button type="button" className="min-h-11" onClick={() => { speech.stop(); setEditing(true); }}>Це тема для обговорення</button></>}
      {!hands && !busy && !voice.listening && turn.draft && <div className="mb-2">
        <p className="mb-2 whitespace-pre-line wrap-anywhere text-sm">{turn.draft}</p>
        <button type="button" className={primary} onClick={() => { speech.stop(); setEditing(true); }}>
          {turn.course ? "Переглянути завдання курсу" : "Переглянути запит і вартість"}
        </button>
      </div>}
      {archiveError && <p role="alert">Не всі репліки збережено. Архів доступний лише в батьківському акаунті.</p>}
      {hands ? <p role="status">{voice.listening ? voice.heard || "Слухаю…" : speech.speaking ? "Говорю…" : "Готую відповідь…"}</p> :
      <Composer text={text} onText={setText} onSend={() => void send()} disabled={voice.listening} sending={busy}
        placeholder="Напиши або скажи" voice={voice} />}
      {voice.available && speech.available && <p className="mt-1 text-xs text-p-muted">У голосовій розмові фрази надсилаються автоматично. У батьківському акаунті зберігається текст. Для завершення скажи «Стоп».</p>}
      {!hands && !busy && !voice.listening && <VoiceArchive resume={rows => {
        reset();
        const last = rows[rows.length - 1]!;
        session.current = last.session;
        let previous: Turn = { state: {}, reply: "" };
        for (const row of rows) previous = converse(previous.state, row.question, name);
        setTurn({ state: previous.state, reply: last.answer, course: previous.course, draft: previous.draft });
        setHistory(rows.slice(-6).flatMap((row, i, list) => [i ? list[i - 1]!.answer : "З архіву", row.question]));
      }} />}
      {!hands && !voice.listening && <div className="flex flex-wrap justify-between gap-2 text-sm text-p-muted">
        {history.length > 0 && <button type="button" className="min-h-11" onClick={reset}>{turn.state.waiting ? "Скасувати курс" : "Нова розмова"}</button>}
        {!busy && !turn.draft && <button type="button" className={button} onClick={() => { speech.stop(); setEditing(true); }}>Майстерні</button>}
      </div>}
    </div>
  </section>;
}

function Editor({ subjects = [], coders, initial, course, talk }: Options & { talk?: boolean; initial: string; course?: boolean }) {
  const [state, create, pending] = useActionState(createBrainstormAction, idle);
  const assistantName = useJarvisName();
  const [text, setText] = useState(initial);
  const [stored, setStored] = useStored("jarvis-rounds");
  const rounds = stored ? clampRounds(stored) : DEFAULT_ROUNDS;
  const voice = useDictation(said => setText(t => joined(t, said)));
  // The parent's own tap wins over the guess from his words.
  const [picked, setPicked] = useState<Intent | null>(talk ? "talk" : course ? "course" : null);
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
    <section>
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
      {guessed && <p role="status" className="mt-2 text-[13px] text-p-muted">Зрозуміла так: {place.name}. Якщо ні, вибери інше.</p>}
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

