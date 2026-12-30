"use client";
import { projectTopic, projectBrief, projectVoiceCue } from "@/lib/mia-project";
import { readMiaCourses } from "@/app/actions/mia-courses";
import { webTurn, webConsentResponse, publicRequest, unsafeQuery, unavailable, type WebResult, type WebTurn } from "@/lib/public-web";
import { useMiaWebEnabled } from "./MiaWebAvailability";
import { voicePlayback } from "@/lib/mia-playback";
import { receiveVoice, VoiceLimitError, VoiceOffError } from "@/lib/mia-stream";
import { createPresence, socialIntent, type WaitKind } from "@/lib/mia-presence";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { contextFor, localReply, type MemoryRow } from "@/lib/mia-context";
import { readVoice, rememberVoice } from "@/app/actions/mia-archive";
import { appendNote, noteFrom } from "@/lib/voice-fields";
import { acceptVoiceDraft, initialGate, voiceGate, type Gate } from "./voiceGate";
import { VoiceArchive } from "./VoiceArchive";
import { useCallback, useActionState, useEffect, useRef, useState, startTransition } from "react";
import { createBrainstormAction, discussFromVoice, type CreateState } from "@/app/actions/brainstorm";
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
import { commands, destinations, findCommand, screenFor } from "@/lib/jarvis-controls";
import { VOICE_MONTH_USD } from "@/lib/mia-stream";
import { applyTheme } from "@/components/ThemeToggle";
import { converse } from "@/lib/mia-dialogue";
import { applyControl, confirmation, needsModel, offerDiscussion, replay, returnGreeting, socialTurn, type SessionTurn } from "@/lib/mia-session";
import { archivedReport, channelHint } from "@/lib/mia-channels";
import { channelReport } from "@/app/actions/mia-report";
import { readMiaDecisions } from "@/app/actions/mia-memory";
import { decisionLabel, decisionMemoryTurn, decisionQuestion, lookupDecisionMemory } from "@/lib/mia-decision-memory";
import type { Remembered } from "@/lib/jarvis-remember";
import { JarvisAvatar } from "./JarvisFace";
import { RoundsPicker } from "./RoundsPicker";
import { DevMaker } from "./DevMaker";
import { TaskMaker } from "./TaskMaker";
import { useStored } from "./useStored";
import { readingPause, useDictation, useSpeech } from "./useVoice";
import { ukrainian } from "@/components/homework/ListenButton";

const money = (usd: number) => `$${usd.toFixed(2).replace(".", ",")}`;
/** Upper estimate of one round of three AIs. */
const ROUND_USD = 0.25;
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
    applyControl(command, applyTheme);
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


type Options = { recovery?: React.MutableRefObject<string>; voiceButton?: React.RefObject<HTMLButtonElement | null>; subjects?: readonly Subject[]; coders?: Record<DevAgent, boolean>; status?: string; close?: () => void };

export function AskJarvis({ recovery, subjects, coders, status, close, voiceButton }: Options) {
  const name = useJarvisName();
  const webEnabled = useMiaWebEnabled();
  const [text, setText] = useState(recovery?.current ?? "");
  const [longReview, reviewLong] = useState(false);
  const draftBox = useRef<HTMLParagraphElement>(null);
  const [turn, setTurn] = useState<SessionTurn>({ state: {}, reply: "Привіт! Як я можу допомогти?" });
  const [history, setHistory] = useState<string[]>([]);
  const [decisionSources, setDecisionSources] = useState<Remembered[]>([]);
  const [discussion, setDiscussion] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [aloud, setAloud] = useState(false);
  const request = useRef(0);
  const speech = useSpeech();
  const voice = useDictation(said => setText(t => joined(t, said)));
  const [presence] = useState(createPresence);
  const cue = useRef<ReturnType<typeof presence.wait> | null>(null);
  const greeted = useRef(false);
  const [smile, setSmile] = useState(0);
  const [caption, setCaption] = useState("");
  const [welcoming, setWelcoming] = useState(false);
  const [hands, setHands] = useState(false);
  const [archiveError, setArchiveError] = useState(false);
  const writes = useRef(Promise.resolve());
  const session = useRef("");
  const recent = useRef<MemoryRow[]>([]);
  const archive = useRef<MemoryRow[]>([]);
  const loading = useRef<Promise<void> | null>(null);
  const archiveReady = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const [chatting, setChatting] = useState(false);
  const [showSections, setShowSections] = useState(false);
  const [webConsent, setWebConsent] = useState(false);
  const [webAnswer, setWebAnswer] = useState<WebResult>();
  const webContext = useRef<WebTurn | undefined>(undefined);
  const pendingWebConsent = useRef<WebTurn | undefined>(undefined);
  const [quiet, setQuiet] = useStored("mia-live-talk");
  const live = quiet !== "off";
  // The month's money ran out: go on with the free replies until the page is opened again.
  const limited = useRef(false);
  // The online voice refused (limit, no connection): the replies stay on screen until the page is opened again.
  const [mute, setMute] = useState(false);
  const muted = useRef(false);
  const online = !speech.available && live && !mute;
  const audible = speech.available || online;
  const freeTalk = useRef(false);
  const running = useRef(false);
  /** The editor was opened from a voice talk: going back continues it. */
  const resumeVoice = useRef(false);
  const [storedRounds] = useStored("jarvis-rounds");
  const rounds = storedRounds ? clampRounds(storedRounds) : DEFAULT_ROUNDS;
  const router = useRouter();
  const submitting = useRef("");
  const gate = useRef<Gate>(initialGate);
  const [mode, showMode] = useState(initialGate);
  useEffect(() => {
    if (recovery) recovery.current = mode.draft ?? (submitting.current || text);
    if (draftBox.current) draftBox.current.scrollTop = draftBox.current.scrollHeight;
  }, [mode.draft, text, recovery]);
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const restart = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = useCallback(() => {
    clearTimeout(expiry.current);
    clearTimeout(restart.current);
    if (gate.current.draft || submitting.current) setText(gate.current.draft || submitting.current);
    submitting.current = "";
    gate.current = initialGate;
    showMode(initialGate);
    cue.current?.cancel();
    setWelcoming(false);
    setCaption("");
    pending.current?.abort();
    webContext.current = undefined;
    pendingWebConsent.current = undefined;
    freeTalk.current = false;
    running.current = false;
    request.current++;
    setChatting(false);
    setHands(false);
    setBusy(false);
    voice.cancel();
    speech.stop();
  }, [voice.cancel, speech.stop]);
  useEffect(() => {
    const hide = () => { if (document.hidden && running.current) stop(); };
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(expiry.current);
      clearTimeout(restart.current);
      cue.current?.cancel();
      running.current = false;
      pending.current?.abort();
      request.current++;
      document.removeEventListener("visibilitychange", hide);
    };
  }, [stop]);

  function audioFailed() {
    setAudioError(true);
    greeted.current = false;
    stop();
  }

  /**
   * Without a Ukrainian voice on the device the online one speaks. Without that one too, the talk still goes on:
   * the reply stays on screen for a while, then the microphone opens.
   * `aloud` replaces what must not leave the app: channel numbers (D-255) and shared-memory excerpts.
   */
  function speak(line: string, done: (ok: boolean) => void, aloud?: string) {
    const read = () => { setTimeout(() => done(true), readingPause(line)); };
    if (ukrainian()) speech.say(line, done);
    else if (!live || muted.current) read();
    else speech.sayOnline(aloud ?? line, ok => {
      if (!ok) setMute(muted.current = true);
      if (ok && aloud === undefined) done(true);
      else read();
    });
  }

  function preload() {
    if (loading.current) return;
    archiveReady.current = false;
    loading.current = readVoice().then(rows => {
      archive.current = rows.filter(row => !recent.current.some(r => r.session === row.session && r.question === row.question && r.answer === row.answer));
      archiveReady.current = true;
    }).catch(() => { archive.current = []; }).finally(() => { loading.current = null; });
  }

  function listen(previous: SessionTurn, retry = true) {
    if (!running.current || document.hidden) { stop(); return; }
    const epoch = request.current;
    voice.listen((words, silent) => {
      if (!running.current || epoch !== request.current) return;
      if (silent && (gate.current.paused || gate.current.draft !== null)) {
        restart.current = setTimeout(() => listen(previous), 300);
        return;
      }
      if (silent && retry) {
        const id = request.current;
        speak("Я тут, слухаю.", ok => {
          if (running.current && id === request.current) {
            if (ok) listen(previous, false);
            else audioFailed();
          }
        });
        return;
      }
      if (!words) { stop(); return; }
      const action = voiceGate(gate.current, words, name);
      if (action === "text" || action === "close") {
        const hasDraft = !!gate.current.draft;
        stop();
        setAloud(false);
        if (action === "close" && !hasDraft) close?.();
        return;
      }
      if ("send" in action) {
        if (gate.current.draft !== null && action.send.length > 700) {
          stop();
          reviewLong(true);
          return;
        }
        if (gate.current.draft === null && socialIntent(words, name) === "stop") { stop(); return; }
        submitting.current = gate.current.draft ?? "";
        clearTimeout(expiry.current);
        gate.current = initialGate;
        showMode(initialGate);
        void send(action.send, previous, true);
        return;
      }
      if (action !== gate.current) {
        clearTimeout(expiry.current);
        if (action.paused || action.draft !== null) expiry.current = setTimeout(stop, 120000);
        gate.current = action;
        showMode(action);
      }
      restart.current = setTimeout(() => listen(previous), 80);
    });
  }

  async function send(words = text, previous = turn, spoken = false) {
    if (!spoken && words.length > 700) { reviewLong(true); if (words.length <= 8000) setEditing(true); return; }
    if (!words.trim() || (!spoken && (busy || voice.listening || running.current))) return;
    speech.stop();
    const id = ++request.current;
    if (spoken && !session.current) session.current = crypto.randomUUID();
    const intent = socialIntent(words, name);
    const social = intent === "stop" ? undefined : intent;
    if (social) setSmile(value => value + 1);
    const memoryQuestion = social ? undefined : decisionQuestion(words, name);
    const waitFor = (kind: WaitKind) => {
      if (!spoken) return;
      cue.current?.cancel();
      const waiting = presence.wait(kind, () => id === request.current && running.current && !document.hidden,
        (line, done) => {
          setCaption(line);
          speak(line, () => {
            if (id === request.current) setCaption("");
            done();
          });
        });
      cue.current = waiting;
      return waiting;
    };
    const context = contextFor(words, spoken ? [...recent.current, ...archive.current] : [], session.current);
    const recall = spoken && context.explicit && !memoryQuestion;
    const note = !social && !recall && !memoryQuestion && !previous.state.waiting && noteFrom(words);
    const decision = spoken && !social && !recall && !memoryQuestion ? confirmation(previous, words) : undefined;
    const { destination, review, control, discuss } = decision ?? {};
    let next: SessionTurn = social
      ? socialTurn(previous, social, kind => presence.line(kind === "hello" && greeted.current && spoken ? "welcomeBack" : kind))
      : recall || memoryQuestion ? { state: previous.state, reply: "" } : decision?.next ?? (note ? { state: {}, reply: appendNote(note) }
      : converse(previous.state, words, name));
    const project = !social && !context.explicit && !memoryQuestion && !note && !decision && !previous.state.waiting && needsModel(next)
      ? projectTopic(words) : undefined;
    const pendingSearch = pendingWebConsent.current;
    pendingWebConsent.current = undefined;
    const consentReply = webEnabled && spoken && !project && !social && !context.explicit && !memoryQuestion && !note && !decision && !previous.state.waiting
      ? webConsentResponse(words, pendingSearch, name) : undefined;
    const declinedWeb = consentReply === "no";
    const web = webEnabled && !declinedWeb && !project && !social && !context.explicit && !memoryQuestion && !note && !decision && !previous.state.waiting
      ? consentReply === "yes" ? pendingSearch : needsModel(next) ? webTurn(words, webContext.current) : undefined
      : undefined;
    webContext.current = undefined;
    setShowSections(false);
    setWebAnswer(undefined);
    const talk = !project && !web && !declinedWeb && spoken && freeTalk.current && !limited.current && !social && !recall && !memoryQuestion && !note && !decision && needsModel(next);
    const unanswered = next;
    // A free answer changes the subject, so a later «детальніше» is not about the channels.
    if (talk) next = { state: next.state, reply: "" };
    if (control) applyControl(control, applyTheme);
    if (spoken && !social && !review && next.course) next.reply += " Відкрити заповнене завдання?";
    setHistory(prev => [...prev, previous.reply, words.trim()].slice(-12));
    reviewLong(false);
    setText("");
    const save = (answer: string) => {
      const exchange = { chat: !!social || talk || recall, session: session.current, question: words, answer };
      recent.current = [exchange, ...recent.current].slice(0, 25);
      writes.current = writes.current.then(() => rememberVoice(exchange)).then(kept => { if (!kept) setArchiveError(true); })
        .catch(() => setArchiveError(true));
    };
    let remainder: string | undefined;
    let excerpt = false;
    if (discuss) {
      setBusy(true);
      const sent = await discussFromVoice(discuss, rounds).catch(() => ({ ok: false, message: "Зв’язок обірвався, запит міг не дійти." }));
      if (id !== request.current) return;
      setBusy(false);
      // A failed hand-over keeps the request: another «так» sends it again.
      next = sent.ok ? { ...next, reply: sent.message } : { ...previous, reply: sent.message + " Передати ще раз?" };
    }
    if (project) {
      setShowSections(project === "features");
      const brief = projectBrief(project);
      next = { state: {}, reply: brief ?? "" };
      if (!brief) {
        setBusy(true);
        const lookup = waitFor("archive");
        next.reply = await readMiaCourses(project === "published")
          .catch(() => "Не змогла перевірити Майстерню курсів. Статус не підтверджено.");
        await lookup?.ready();
        if (id !== request.current) return;
        setBusy(false);
      }
    } else if (declinedWeb) {
      next = { state: {}, reply: "Добре, не шукатиму в інтернеті." };
    } else if (web) {
      next = { state: {}, reply: unavailable };
      if (web.clarify) {
        webContext.current = web;
        next.reply = web.clarify;
      } else if (!publicRequest(web.query)) next.reply = unsafeQuery;
      else if (limited.current) next.reply = "Ліміт живої розмови вичерпано.";
      else if (!webConsent && consentReply !== "yes") {
        if (spoken) {
          pendingWebConsent.current = web;
          next.reply = "Можу пошукати в інтернеті. Запит піде в OpenAI, можливі витрати. Шукати?";
        } else next.reply = "Для пошуку дозволь передачу запиту в OpenAI через перемикач «Вебпошук».";
      }
      else {
        setBusy(true);
        const controller = new AbortController();
        pending.current = controller;
        const feedback = waitFor("think");
        try {
          const response = await fetch("/api/parent/mia", {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
            body: JSON.stringify({ consent: true, web: true, webConsent: true, question: web.query, memory: [] }),
          });
          if (response.status === 404) next.reply = "Вебпошук зараз вимкнений.";
          else if (response.status === 402) next.reply = "Вичерпано бюджет для пошуку.";
          else if (response.ok) {
            const data: WebResult = await response.json();
            if (id !== request.current) return;
            if (typeof data.reply === "string" && Array.isArray(data.sources)) {
              next.reply = data.reply;
              if (data.sources.length) {
                webContext.current = web;
                setWebAnswer(data);
              }
            }
          }
        } catch { next.reply = unavailable; }
        finally {
          await feedback?.ready();
          if (pending.current === controller) pending.current = null;
        }
        if (id !== request.current) return;
        setBusy(false);
      }
    } else if (memoryQuestion) {
      setBusy(true);
      const lookup = waitFor("archive");
      const result = await lookupDecisionMemory(memoryQuestion, readMiaDecisions);
      await lookup?.ready();
      if (id !== request.current) return;
      setBusy(false);
      next = decisionMemoryTurn(previous, result);
      const found = result.status === "ok" ? result.found : [];
      excerpt = found.length > 0;
      setDecisionSources(found);
    } else if (recall) {
      if (loading.current && !context.quote) {
        setBusy(true);
        const lookup = waitFor("archive");
        await Promise.race([loading.current, new Promise(resolve => setTimeout(resolve, 4500))]);
        await lookup?.ready();
        if (id !== request.current) return;
        setBusy(false);
      }
      const { quote, current } = contextFor(words, [...recent.current, ...archive.current], session.current);
      next.reply = quote ? (current ? "Щойно ти сказав: «" : "Минулого разу ти сказав: «") + quote + "»."
        : loading.current ? "Архів ще завантажується. Запитай ще раз за мить."
        : archiveReady.current ? "У недавніх розмовах не знайшла такої репліки." : "Архів зараз недоступний.";
    } else if (talk) {
      setBusy(true);
      const controller = new AbortController();
      pending.current = controller;
      const feedback = waitFor("think");
      try {
        const answer = await voicePlayback(controller.signal, async (network, emit) => {
          const response = await fetch("/api/parent/mia", {
            method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, signal: network,
            body: JSON.stringify({ consent: true, question: words, memory: context.memory }),
          });
          return receiveVoice(response, emit);
        }, async (first, started) => {
          await feedback?.ready();
          if (id !== request.current || controller.signal.aborted) return false;
          started();
          setDecisionSources([]);
          setTurn({ state: unanswered.state, reply: first });
          setCaption(first);
          return new Promise<boolean>(resolve => {
            controller.signal.addEventListener("abort", () => resolve(false), { once: true });
            speak(first, resolve);
          });
        }, save);
        await feedback?.ready();
        next.reply = answer.reply;
        remainder = answer.rest;
      } catch (error) {
        await feedback?.ready();
        if (id !== request.current) return;
        if (submitting.current) { stop(); return; }
        if (error instanceof VoiceLimitError) {
          limited.current = true;
          next = offerDiscussion(unanswered, rounds * ROUND_USD);
          if (!(error instanceof VoiceOffError)) next.reply = "Ліміт живої розмови на цей місяць вичерпано. " + next.reply;
        } else next.reply = "Не отримала відповідь. Я слухаю, можемо продовжити.";
      } finally {
        feedback?.cancel();
        if (id === request.current) setCaption("");
        if (pending.current === controller) pending.current = null;
      }
      if (id !== request.current) return;
      setBusy(false);
    } else if (spoken && next.draft && !next.course && !discuss) {
      const reply = localReply(words);
      if (reply) {
        delete next.draft;
        next.reply = reply;
      } else if (!review) next = offerDiscussion(next, rounds * ROUND_USD);
    }
    let told = false;
    if (next.read) {
      setBusy(true);
      const checking = next.speak === false ? undefined : waitFor("report");
      const report = await channelReport(next.read)
        .catch(() => ({ text: "Не вдалося прочитати дані каналів. Спробуй ще раз за хвилину.", told: false }));
      const channel = next.state.report;
      told = report.told;
      if (told) next.reply += report.text + (channel ? channelHint(channel) : "");
      // Nothing was said about the channels yet: no promise of more, and the next question tries again.
      // When it fails again, she offers the screen instead of reading the same refusal in a circle.
      // The question is spent: a «так» to that offer must not read again.
      else {
        const { focus } = next.read, stuck = (previous.state.report?.stuck ?? 0) + 1;
        next = { ...next, read: undefined, reply: stuck < 2 ? report.text : stuck === 2 ? "Дані каналів досі не читаються. Стан підключення видно на екрані «Центр росту YouTube». Відкрити?" : "Поки без змін. Скажи «так», і відкрию екран.",
          state: channel ? { report: { ...channel, told: [], stuck } } : {}, ...(stuck > 1 ? { command: screenFor(focus) } : {}) };
      }
      await checking?.ready();
      if (id !== request.current) return;
      setBusy(false);
      if (next.speak && !audible) next.reply += "\nУкраїнський голос на цьому пристрої недоступний.";
    }
    acceptVoiceDraft(submitting, recovery);
    if (!social && !memoryQuestion) setDiscussion(web || project || declinedWeb ? "" : words);
    if (!memoryQuestion) setDecisionSources([]);
    setTurn(next);
    const onScreen = told ? "Показую числа на екрані." : excerpt ? "Знайшла. Запис на екрані." : projectVoiceCue(project);
    if (!spoken) {
      if (audible && (next.speak ?? aloud)) {
        setAudioError(false);
        speak(next.reply, ok => { if (!ok && id === request.current) setAudioError(true); }, onScreen);
      }
      return;
    }

    // Shared-memory excerpts are read live; never copy them to the voice archive/model context.
    // Google's numbers are not stored either.
    if (!memoryQuestion && !project && !web && !declinedWeb) save(next.read && told ? archivedReport(next.read) : next.reply);
    const finish = (ok: boolean) => {
      if (id !== request.current || !running.current) return;
      if (!ok) { audioFailed(); return; }
      if (next.farewell) { stop(); return; }
      if (destination) {
        stop();
        close?.();
        router.push(destination);
      } else if (review) {
        stop();
        resumeVoice.current = true;
        setEditing(true);
      } else listen(next);
    };
    // Keep writes ordered without waiting on the archive to reopen the mic.
    if (next.speak === false) finish(true);
    else if (remainder === "") finish(true);
    else speak(remainder ?? next.reply, finish, onScreen);
  }
  function reset() {
    setShowSections(false);
    setWebAnswer(undefined);
    webContext.current = undefined;
    pendingWebConsent.current = undefined;
    setWebConsent(false);
    session.current = "";
    setArchiveError(false);
    if (running.current || pending.current) stop();
    request.current++;
    speech.stop();
    setBusy(false);
    setTurn({ state: {}, reply: "Про що поговоримо?" });
    setHistory([]);
    setDecisionSources([]);
    reviewLong(false);
    setText("");
  }
  const canTalk = voice.available;
  function startOrStopVoice(longTask = false) {
    if (running.current) { stop(); return; }
    if (!canTalk || busy || voice.listening || text.trim() || document.hidden) return;
    setAudioError(false);
    speech.stop();
    setChatting(live);
    freeTalk.current = live;
    preload();
    running.current = true;
    setHands(true);
    const previous = { ...turn, leaving: false, farewell: false };
    if (longTask) {
      gate.current = {paused:false, draft:""};
      showMode(gate.current);
      expiry.current = setTimeout(stop, 120000);
      listen(previous);
      return;
    }
    if (!audioError && !turn.farewell && (greeted.current || history.length || turn.state.waiting || turn.command || turn.draft)) {
      listen(previous);
      return;
    }
    greeted.current = true;
    const id = ++request.current;
    const greeting = turn.farewell ? returnGreeting(turn) : presence.line("hello");
    setTurn({ ...previous, reply: greeting });
    setSmile(value => value + 1);
    setWelcoming(true);
    setCaption(greeting);
    speak(greeting, ok => {
      if (!running.current || id !== request.current) return;
      if (!ok) { audioFailed(); return; }
      setCaption("");
      setWelcoming(false);
      listen({ ...previous, reply: greeting });
    });
  }

  if (editing) return <div>
    <button type="button" className={button} onClick={() => {
      setEditing(false);
      if (resumeVoice.current) { resumeVoice.current = false; startOrStopVoice(); }
    }}>← До розмови</button>
    <Editor subjects={subjects} coders={coders} initial={longReview ? text : turn.command ? discussion : turn.draft ?? text} talk={longReview || !!turn.command} course={longReview ? undefined : turn.course} />
  </div>;
  return <section aria-label={name} className="mb-4 rounded-3xl bg-[#111c3a] p-2 text-white">
    <div className="flex items-center gap-3 px-2 py-3">
      <JarvisAvatar smile={smile} greet={!!close} mood={mode.paused ? "idle" : voice.listening ? "listening" : speech.speaking ? "speaking" : busy ? "thinking" : "idle"}
        motion={speech.motion} className={close ? "size-28" : "size-20"} />
      <div className="min-w-0">
        {!close && <Link href="/parent/settings#assistant-name" className="wrap-anywhere font-bold underline">{name}</Link>}
        {status && <p className="text-sm text-[#b9c8ee]">{status}</p>}
        {canTalk && <button type="button" ref={voiceButton} aria-pressed={hands}
          className="block min-h-11 rounded-full bg-white px-3 text-sm font-bold text-slate-900 disabled:opacity-50"
          disabled={!hands && (busy || voice.listening || !!text.trim())}
          onClick={() => startOrStopVoice()}>{hands ? "Завершити голосову розмову" : "Голосова розмова"}</button>}
        {hands && welcoming && <button type="button" className="min-h-11 font-bold" onClick={() => {
          if (!running.current || voice.listening) return;
          request.current++;
          speech.stop();
          setCaption("");
          setWelcoming(false);
          listen({ ...turn, leaving: false });
        }}>Пропустити привітання</button>}
        {hands && !welcoming && speech.speaking && chatting && <button type="button" className="min-h-11 font-bold"
          onClick={() => {
            if (!running.current || !freeTalk.current || voice.listening) return;
            request.current++;
            cue.current?.cancel();
            setCaption("");
            pending.current?.abort();
            pendingWebConsent.current = undefined;
            webContext.current = undefined;
            setBusy(false);
            speech.stop();
            listen(turn);
          }}>Перервати й говорити</button>}
        {webEnabled && !hands && <label className="block py-2 text-sm">
          <input type="checkbox" aria-label="Вебпошук" checked={webConsent} disabled={busy}
            onChange={e => setWebConsent(e.target.checked)} /> Вебпошук · дозволити надсилати запити до OpenAI без історії розмови. Можливі витрати за запит.
        </label>}
        {!hands && canTalk &&
          <label className="block py-2 text-sm"><input type="checkbox" checked={live} onChange={e => setQuiet(e.target.checked ? "" : "off")} /> Жива розмова · до ${VOICE_MONTH_USD} на місяць</label>}
        {!hands && audible && <button type="button" aria-pressed={aloud} className="block min-h-11 text-sm"
          onClick={() => { speech.stop(); setAloud(!aloud); }}>{aloud ? "Читати текстові відповіді ✓" : "Озвучувати текстові відповіді"}</button>}
        {!hands && speech.speaking && <button type="button" className="min-h-11" onClick={speech.stop}>Зупинити</button>}
      </div>
    </div>
    <div className="rounded-2xl bg-p-surface p-3 text-p-text">
      {history.length > 0 && <details className="mb-2 text-sm text-p-muted">
        <summary className="cursor-pointer py-2">Попередні репліки</summary>
        {history.map((line, i) => <p className="mb-2 wrap-anywhere" key={i}>{i % 2 ? "Ти" : name} · {line}</p>)}
      </details>}
      <p role="status" className="mb-3 whitespace-pre-line wrap-anywhere">{caption || (busy ? "Готую відповідь…" : turn.reply)}</p>
      {showSections && turn.reply === projectBrief("features") && <details className="mb-3 text-sm">
        <summary className="cursor-pointer py-2">Що можна зробити в кожному розділі</summary>
        {destinations.map(item => <p className="py-2" key={item.href}>
          <Link href={item.href} className="font-bold underline" onClick={stop}>{item.label}</Link> · {item.about}
        </p>)}
      </details>}
      {!busy && webAnswer?.checkedAt && turn.reply === webAnswer.reply && <section aria-label="Вебджерела" className="mb-3 text-sm">
        <p>Перевірено {new Date(webAnswer.checkedAt).toLocaleString("uk-UA", { timeZoneName: "short" })}</p>
        {webAnswer.sources.map((url, i) => <a key={url} className="block py-2 underline wrap-anywhere"
          href={url} target="_blank" rel="noopener noreferrer">{i + 1}. {new URL(url).hostname}</a>)}
      </section>}
      {decisionSources.length > 0 && <section aria-label="Джерела зі спільної пам’яті" className="mb-3 space-y-2">
        {decisionSources.map((source, i) => <div key={source.id + "-" + i} className="rounded-xl border border-p-line p-3 text-sm wrap-anywhere">
          <p className="font-bold">{decisionLabel(source.kind)} · {new Date(source.at).toLocaleDateString("uk-UA")}</p>
          <p className="my-1 whitespace-pre-line">{source.text}</p>
          <Link href={"/parent/brainstorm/" + source.id} prefetch={false} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold text-p-primary underline">{source.title} ↗</Link>
        </div>)}
      </section>}
      {!hands && !busy && !voice.listening && turn.command && <><CommandPreview command={turn.command} close={close ?? reset} />
        <button type="button" className="min-h-11" onClick={() => { speech.stop(); setEditing(true); }}>Це тема для обговорення</button></>}
      {!hands && !busy && !voice.listening && turn.draft && <div className="mb-2">
        <p className="mb-2 whitespace-pre-line wrap-anywhere text-sm">{turn.draft}</p>
        <button type="button" className={primary} onClick={() => { speech.stop(); setEditing(true); }}>
          {turn.course ? "Переглянути завдання курсу" : "Переглянути запит і вартість"}
        </button>
      </div>}
      {audioError && <p role="alert" className="mb-2 text-sm font-bold">Не вдалося відтворити голос. Перевір медіагучність і український голос на пристрої. Натисни «Голосова розмова», щоб повторити.</p>}
      {!canTalk && <p role="status" className="mb-2 text-sm">Браузер не підтримує розпізнавання мовлення. Можна написати повідомлення.</p>}
      {canTalk && !audible && <p role="status" className="mb-2 text-sm">{live
        ? "Онлайн-голос зараз недоступний, тому відповіді з’являються текстом. У звичайній розмові сказане надсилається автоматично."
        : "На цьому пристрої немає українського голосу, тому відповіді з’являються текстом. Увімкни «Жива розмова», і я говоритиму."}</p>}
      {archiveError && <p role="alert">Ця розмова не зберігається повністю. Архів працює, коли ти входиш своїм Google-акаунтом, а не через PIN.</p>}
      {hands && mode.draft !== null && <div className="break-words rounded-xl bg-p-bg p-3">
        <b>Чернетка · {mode.draft.length} знаків</b>
        <p ref={draftBox} className="max-h-32 overflow-auto">{mode.draft}</p>
        До 700 знаків — діалог, до 8000 — перегляд завдання перед обговоренням.
        Скажи окремо «Міа, оброби» або «Міа, скасуй диктування». Після 2 хв тиші чернетка перейде в текст.
      </div>}
      {!hands && text.length > 700 && <div role="status">
        {text.length > 8000 ? "Скороти до 8000 знаків або розділи завдання. Текст збережено в полі." :
          <button className={button} type="button" onClick={() => { reviewLong(true); setEditing(true); }}>Переглянути довге завдання у Мозковому штурмі · {text.length}/8000</button>}
      </div>}
      {hands && !mode.paused && mode.draft === null && <p className="text-sm">Для довгого завдання спочатку скажи «Дослухай до кінця». «Пауза» залишає мікрофон увімкненим до 2 хв. «Стоп» вимикає його.</p>}
      {hands ? <p role="status">{mode.paused ? "Пауза · мікрофон слухає команди до 2 хв. Скажи «Продовжити» або «Стоп»." : voice.listening ? voice.heard || "Слухаю…" : mode.draft !== null ? "Слухаю…" : speech.speaking ? "Говорю…" : busy ? null : !audible ? "Прочитай відповідь, зараз знову слухатиму…" : "Готую відповідь…"}</p> :
      <Composer text={text} onText={value => { reviewLong(false); setText(value); }} onSend={() => void send()} disabled={voice.listening} sending={busy}
        placeholder="Напиши або скажи" voice={voice} onTalk={canTalk ? () => startOrStopVoice() : undefined} />}
      {!hands && canTalk && !busy && !voice.listening && (text.trim()
        ? <p className="text-sm">Щоб почати розмову, надішли або очисть чернетку.</p>
        : <div className="flex flex-wrap gap-2">
          <button type="button" className="min-h-11 text-sm underline" onClick={voice.toggle}>Надиктувати чернетку</button>
          <button type="button" className="min-h-11 text-sm font-bold underline" onClick={() => startOrStopVoice(true)}>Довге завдання · чекати команди</button>
        </div>)}
      {canTalk && <p className="mt-1 text-xs text-p-muted">У звичайній розмові фрази надсилаються автоматично. У довгому завданні — після «Міа, оброби». Для живої відповіді моделі передаються репліка й до 5 уривків розмов без імен. Якщо на пристрої немає українського голосу, відповідь без імен озвучує ElevenLabs. У батьківському акаунті зберігається текст. Запитай «Про що ми говорили?» або «Що я казав про космос?» для пошуку в недавніх розмовах. «Що ми вирішили про голос?» шукає рішення у спільній пам’яті. Для тексту скажи «Стоп», для закриття вікна — «Закрий Джарвіс».</p>}
      {!hands && !busy && !voice.listening && <VoiceArchive resume={rows => {
        reset();
        const last = rows[rows.length - 1]!;
        session.current = last.session;
        recent.current = [...rows].reverse().slice(0, 25);
        setTurn(replay(rows, name));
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
        Claude, ChatGPT і Gemini обговорять це й зупиняться, щойно дійдуть згоди або мине {roundsLabel(rounds)}: приблизно до {money(rounds * ROUND_USD)}. Сторінку можна закрити.{" "}
        <Link href="/parent/brainstorm?new=1#new" className="inline-flex min-h-11 items-center font-bold text-p-primary">З файлами або приватно →</Link>
      </p>
      </>}
      </>}
      </div>
    </section>
  );
}

