"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { TutorAvatar, type VoiceState } from "@/components/TutorAvatar";
import { stopCurrentlyPlaying } from "@/components/shared/singleAudioPlayback";
import { uk } from "@/i18n/uk";
import type { VoiceTarget, VoiceTurn } from "@/lib/voice";
import type { DeckVoiceTarget } from "@/lib/lesson-hub/dialogue";
import { documentAllowsMicrophone } from "./microphonePolicy";
import { playbackTiming } from "./playbackTiming";
import { resumeVoiceOutput, watchVoiceOutput } from "./outputRecovery";
import { playWaitingFeedback } from "./waitingFeedback";

type Phase = "idle" | "connecting" | "listening" | "recording" | "thinking" | "speaking" | "muted";

/**
 * UI/UX research 2026-10-22 (`docs/09-ui-ux-teen-research.md`): this panel
 * showed the voice state as plain text only — the "flame" avatar
 * (`TutorAvatar`, docs/04 §5/§5.1) already has breathing/spin/sway
 * animations for exactly these states but was never rendered here. No new
 * design needed: its abstract glowing-orb look already matches the
 * restrained, non-cartoonish tone Alex asked for (2026-10-22 decision).
 */
const AVATAR_STATE: Record<Phase, VoiceState> = {
  idle: "idle",
  connecting: "thinking",
  listening: "listening",
  recording: "listening",
  thinking: "thinking",
  speaking: "speaking",
  muted: "paused",
};
interface VoiceLease { id: string; expiresAt: string }
interface WaitingState { acknowledgement: ReturnType<typeof setTimeout>; tick: ReturnType<typeof setInterval>; stopSound?: () => void }
interface Props {
  target: VoiceTarget | DeckVoiceTarget;
  onTurn: (turn: VoiceTurn) => void;
  onActiveChange?: (active: boolean) => void;
  /** A phrase was sent, but its answer did not come back here: a server code, or "interrupted". It may still be in the history. */
  onUnfinished?: (code: string) => void;
  /** Lesson screen: the mascot leads, shorter words, no settings before the start. */
  hub?: boolean;
}
class VoiceProblem extends Error { constructor(message: string, readonly code: string) { super(message); } }

/** A new target always owns a new microphone lifecycle, even without a caller-supplied key. */
export function VoiceConversation(props: Props) {
  return <VoiceSession key={JSON.stringify(props.target)} {...props} />;
}

function VoiceSession({ target, onTurn, onActiveChange, onUnfinished, hub = false }: Props) {
  const t = uk.child.voice;
  const owner = useId();
  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState("");
  const [policyBlocked, setPolicyBlocked] = useState(false);
  const [ending, setEnding] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  // UI/UX decision 2026-10-22: sound feedback defaults OFF — a child could be
  // wearing headphones or sitting next to a parent/sleeping sibling; it's an
  // opt-IN, not opt-out (docs/09-ui-ux-teen-research.md Q4).
  const [waitingSound, setWaitingSound] = useState(false);
  const waitingSoundEnabled = useRef(false);
  const [isMuted, setIsMuted] = useState(false);
  const muted = useRef(false);
  const needsResume = useRef(false);
  const callbacks = useRef({ onTurn, onActiveChange, onUnfinished });
  useEffect(() => { callbacks.current = { onTurn, onActiveChange, onUnfinished }; }, [onTurn, onActiveChange, onUnfinished]);
  const mounted = useRef(true);
  const active = useRef(false);
  const generation = useRef(0);
  const safetyEnding = useRef(false);
  const session = useRef<VoiceLease | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const outputAbort = useRef<AbortController | null>(null);
  const outputWatch = useRef<(() => void) | null>(null);
  const requests = useRef(new Set<{ controller: AbortController; timeout: ReturnType<typeof setTimeout> }>());
  const heartbeat = useRef<ReturnType<typeof setInterval> | null>(null);
  const detector = useRef<ReturnType<typeof setInterval> | null>(null);
  const listening = useRef<(() => void) | null>(null);
  const waiting = useRef<WaitingState | null>(null);

  const endWaiting = useCallback((expected?: WaitingState) => {
    if (expected && waiting.current !== expected) return;
    const pending = waiting.current;
    waiting.current = null;
    if (pending) {
      clearTimeout(pending.acknowledgement);
      clearInterval(pending.tick);
      pending.stopSound?.();
    }
    if (mounted.current) setWaitSeconds(0);
  }, []);

  const stop = useCallback((message = "") => {
    const wasActive = active.current;
    if (waiting.current) callbacks.current.onUnfinished?.("interrupted");
    endWaiting();
    generation.current += 1;
    active.current = false;
    safetyEnding.current = false;
    listening.current = null;
    muted.current = false;
    needsResume.current = false;
    requests.current.forEach(({ controller, timeout }) => { clearTimeout(timeout); controller.abort(); });
    requests.current.clear();
    outputAbort.current?.abort();
    outputAbort.current = null;
    if (detector.current !== null) clearInterval(detector.current);
    if (heartbeat.current !== null) clearInterval(heartbeat.current);
    detector.current = null;
    heartbeat.current = null;
    const recording = recorder.current;
    recorder.current = null;
    if (recording) {
      recording.onstop = null;
      recording.ondataavailable = null;
      recording.onerror = null;
      try { if (recording.state !== "inactive") recording.stop(); } catch { /* Already stopped by the browser. */ }
    }
    outputWatch.current?.();
    outputWatch.current = null;
    const playback = source.current;
    source.current = null;
    if (playback) {
      playback.onended = null;
      try { playback.stop(); } catch { /* Already ended. */ }
    }
    const mic = stream.current;
    stream.current = null;
    mic?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    const audioContext = context.current;
    context.current = null;
    if (audioContext) void audioContext.close().catch(() => {});
    const old = session.current;
    session.current = null;
    if (old) void fetch("/api/voice/session", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: old.id, action: "stop" }), keepalive: true,
    }).catch(() => {});
    if (wasActive) callbacks.current.onActiveChange?.(false);
    if (mounted.current) { setPhase("idle"); setEnding(false); setNotice(message); setIsMuted(false); }
  }, [endWaiting]);

  useEffect(() => {
    mounted.current = true;
    const background = () => { if (active.current) stop(t.backgroundStop); };
    const visibility = () => { if (document.visibilityState === "hidden") background(); };
    const otherAudio = () => { if (active.current) stop(t.otherAudio); };
    const otherVoice = (event: Event) => { if ((event as CustomEvent).detail !== owner) otherAudio(); };
    window.addEventListener("pagehide", background);
    window.addEventListener("lesson-navigation", background);
    window.addEventListener("lesson-voice-start", otherVoice);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("play", otherAudio, true);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", background);
      window.removeEventListener("lesson-navigation", background);
      window.removeEventListener("lesson-voice-start", otherVoice);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("play", otherAudio, true);
      stop();
    };
  }, [stop, t.backgroundStop, t.otherAudio, owner]);

  async function jsonRequest<T>(url: string, body: BodyInit, json: boolean, timeoutMs = 35_000, timing?: ReturnType<typeof playbackTiming>): Promise<T> {
    const controller = new AbortController();
    const item = { controller, timeout: setTimeout(() => controller.abort(), timeoutMs) };
    requests.current.add(item);
    try {
      const response = await fetch(url, {
        method: "POST", headers: json ? { "content-type": "application/json" } : undefined,
        body, signal: controller.signal,
      });
      timing?.response(response);
      const data: unknown = await response.json().catch(() => { throw new Error(t.unavailable); });
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(t.unavailable);
      const problem = data as { error?: unknown; message?: unknown };
      if (!response.ok || problem.error) throw new VoiceProblem(typeof problem.message === "string" ? problem.message : t.unavailable, typeof problem.error === "string" ? problem.error : "voice_unavailable");
      return data as T;
    } finally {
      clearTimeout(item.timeout);
      requests.current.delete(item);
    }
  }

  async function leaseRequest(body: Record<string, unknown>): Promise<VoiceLease> {
    const lease = await jsonRequest<VoiceLease>("/api/voice/session", JSON.stringify(body), true);
    if (typeof lease.id !== "string" || !lease.id || !Number.isFinite(Date.parse(lease.expiresAt))) throw new Error(t.unavailable);
    return lease;
  }

  async function start() {
    if (active.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined" || typeof AudioContext === "undefined") {
      setNotice(t.unsupported);
      return;
    }
    if (documentAllowsMicrophone() === false) { setPolicyBlocked(true); setNotice(t.documentPolicyBlocked); return; }
    setPolicyBlocked(false);
    const token = ++generation.current;
    active.current = true;
    callbacks.current.onActiveChange?.(true);
    safetyEnding.current = false;
    setEnding(false);
    setNotice("");
    setPhase("connecting");
    const valid = () => mounted.current && active.current && generation.current === token;
    try {
      window.dispatchEvent(new CustomEvent("lesson-voice-start", { detail: owner }));
      stopCurrentlyPlaying();
      document.querySelectorAll("audio").forEach((audio) => audio.pause());
      // Unlock output in the tap handler before asynchronous network work (mobile autoplay).
      const audioContext = new AudioContext();
      context.current = audioContext;
      const output = new AbortController();
      outputAbort.current = output;
      const running = await resumeVoiceOutput(audioContext, output.signal);
      if (!valid()) return;
      if (!running) { stop(t.unavailable); return; }
      const lease = await leaseRequest({ target });
      if (!valid()) {
        // Fetch can finish after stop even if its AbortSignal was ignored.
        void fetch("/api/voice/session", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: lease.id, action: "stop" }), keepalive: true,
        }).catch(() => {});
        return;
      }
      session.current = lease;
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false,
      });
      if (!valid()) { mic.getTracks().forEach((track) => track.stop()); return; }
      stream.current = mic;
      mic.getTracks().forEach((track) => { track.onended = () => { if (valid()) stop(t.connectionLost); }; });
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(mic).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error(t.recordingUnsupported);
      heartbeat.current = setInterval(() => {
        if (!valid() || !session.current) return;
        void leaseRequest({ id: session.current.id, action: "renew" })
          .then((next) => { if (valid()) session.current = next; })
          .catch((error) => { if (valid()) stop(error instanceof Error ? error.message : t.unavailable); });
      }, 25_000);
      let idleSince = Date.now();
      let captureRecovery = false;
      let waitForQuiet = false;

      const listen = () => {
        if (!valid() || safetyEnding.current || captureRecovery) return;
        // A mute toggled during "thinking"/"speaking" must not start a new
        // recording once that turn ends — wait here, `toggleMute` resumes by
        // calling `listening.current?.()` once the child unmutes (same path
        // `interrupt()` already used to resume a listening cycle).
        if (muted.current) { needsResume.current = true; setPhase("muted"); return; }
        needsResume.current = false;
        // Unmute, interrupt and natural return from the reply all reach this
        // gate. A user gesture can unlock Web Audio, but never start a recorder
        // or sample a frozen analyser before that succeeds.
        if (audioContext.state !== "running") {
          captureRecovery = true;
          setPhase("connecting");
          void resumeVoiceOutput(audioContext, output.signal).then(running => {
            captureRecovery = false;
            if (!valid()) return;
            if (!running || audioContext.state !== "running") { stop(t.unavailable); return; }
            idleSince = Date.now();
            listen();
          });
          return;
        }
        try {
          setPhase("listening");
          const recording = new MediaRecorder(mic, { mimeType, audioBitsPerSecond: 64_000 });
          recorder.current = recording;
          const chunks: Blob[] = [];
          const began = Date.now();
          let heard = false;
          let lastSound = began;
          let soundMark = performance.now();
          let discard = false;
          let captureInterrupted = false;
          let quietSince: number | null = null;
          let bytes = 0;
          recording.ondataavailable = (event) => {
            if (!valid() || recorder.current !== recording) return;
            bytes += event.data.size;
            if (bytes > 1_000_000) { stop(t.recordingTooLarge); return; }
            if (event.data.size) chunks.push(event.data);
          };
          recording.onerror = () => { if (valid() && recorder.current === recording) stop(t.unavailable); };
          recording.onstop = () => {
            if (!valid() || recorder.current !== recording) return;
            recorder.current = null;
            if (detector.current !== null) clearInterval(detector.current);
            detector.current = null;
            outputWatch.current?.();
            outputWatch.current = null;
            if (captureInterrupted || audioContext.state !== "running") {
              // The analyser may have frozen mid-phrase. Do not send partial
              // or stale audio to the server, even if MediaRecorder kept going.
              idleSince = Date.now();
              waitForQuiet = true;
              setNotice(t.notHeard);
              listen();
              return;
            }
            if (discard) { listen(); return; }
            void sendTurn(new Blob(chunks, { type: mimeType }), soundMark);
          };
          recording.start(1000);
          outputWatch.current = watchVoiceOutput(audioContext, () => {
            if (valid() && recorder.current === recording) stop(t.unavailable);
          }, { onInterrupted: () => { captureInterrupted = true; } });
          detector.current = setInterval(() => {
            if (!valid()) return;
            try {
              const now = Date.now();
              // Ignore frozen samples during suspension. If the context
              // recovers, discard this recording and resume with a fresh phrase.
              if (audioContext.state !== "running") { captureInterrupted = true; return; }
              if (captureInterrupted) {
                if (detector.current !== null) clearInterval(detector.current);
                detector.current = null;
                if (recording.state !== "inactive") recording.stop();
                return;
              }
              analyser.getFloatTimeDomainData(samples);
              const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
              if (waitForQuiet) {
                // Do not mistake the tail of the interrupted phrase for a
                // new request. Discard this buffer after a brief quiet gap.
                if (now - idleSince >= 60_000) { stop(t.silenceStop); return; }
                if (rms > 0.025) quietSince = null;
                else {
                  quietSince ??= now;
                  if (now - quietSince >= 320) {
                    waitForQuiet = false;
                    discard = true;
                    if (detector.current !== null) clearInterval(detector.current);
                    detector.current = null;
                    if (recording.state !== "inactive") recording.stop();
                  }
                }
                return;
              }
              if (rms > 0.025) {
                if (!heard) { setNotice(""); setPhase("recording"); }
                heard = true;
                lastSound = now;
                soundMark = performance.now();
                idleSince = now;
              }
              if (now - idleSince >= 60_000) { stop(t.silenceStop); return; }
              if ((!heard && now - began >= 2_000) || (heard && (now - lastSound > 900 || now - began >= 25_000))) {
                discard = !heard;
                if (detector.current !== null) clearInterval(detector.current);
                detector.current = null;
                if (recording.state !== "inactive") recording.stop();
              }
            } catch { if (valid()) stop(t.unavailable); }
          }, 80);
        } catch { if (valid()) stop(t.unavailable); }
      };

      const sendTurn = async (blob: Blob, soundMark: number) => {
        if (!valid() || !session.current) return;
        endWaiting();
        setPhase("thinking");
        const beganWaiting = Date.now();
        const pending: NonNullable<typeof waiting.current> = {
          acknowledgement: setTimeout(() => {
            if (!valid() || waiting.current !== pending || !waitingSoundEnabled.current) return;
            pending.stopSound = playWaitingFeedback(audioContext, t.waitAcknowledgement);
          }, 1200),
          tick: setInterval(() => {
            if (valid() && waiting.current === pending) setWaitSeconds(Math.floor((Date.now() - beganWaiting) / 1000));
          }, 1000),
        };
        waiting.current = pending;
        const form = new FormData();
        form.set("id", session.current.id);
        // One id per phrase: a repeated delivery is never answered twice (Child Hub T12).
        if (target.kind === "deck") form.set("turnId", crypto.randomUUID());
        form.set("audio", blob, mimeType.includes("mp4") ? "voice.mp4" : mimeType.includes("ogg") ? "voice.ogg" : "voice.webm");
        try {
          const timing = playbackTiming(soundMark);
          const turn = await jsonRequest<VoiceTurn | { text: "" }>("/api/voice/turn", form, false, 120_000, timing);
          endWaiting(pending);
          if (!valid()) return;
          if (!("message" in turn)) { setNotice(t.notHeard); idleSince = Date.now(); listen(); return; }
          safetyEnding.current = turn.endReason === "safety" || (!turn.endReason && !!turn.endConversation);
          setEnding(safetyEnding.current);
          callbacks.current.onTurn(turn);
          if (!valid()) return;
          if (!turn.audio) { stop(safetyEnding.current ? t.safetyStop : turn.endConversation ? t.sessionEnded : t.audioUnavailable); return; }
          const audioBytes = Uint8Array.from(atob(turn.audio.audioBase64), (char) => char.charCodeAt(0));
          const buffer = await audioContext.decodeAudioData(audioBytes.buffer);
          if (!valid()) return;
          // On a phone the OS may suspend Web Audio during a long answer. A
          // scheduled buffer would then never end, leaving the mic off forever.
          // The reply already exists in text; never resend the phrase to fix sound.
          const lostOutput = () => stop(safetyEnding.current ? t.safetyStop : t.audioUnavailable);
          if (audioContext.state !== "running") {
            const recovered = await resumeVoiceOutput(audioContext, output.signal);
            if (!valid()) return;
            if (!recovered) { lostOutput(); return; }
          }
          const playback = audioContext.createBufferSource();
          playback.buffer = buffer;
          playback.connect(audioContext.destination);
          source.current = playback;
          setNotice("");
          setPhase("speaking");
          playback.onended = () => {
            if (!valid() || source.current !== playback) return;
            outputWatch.current?.();
            outputWatch.current = null;
            source.current = null;
            if (turn.endConversation) stop(safetyEnding.current ? t.safetyStop : t.sessionEnded);
            else { idleSince = Date.now(); listen(); }
          };
          playback.start();
          outputWatch.current = watchVoiceOutput(audioContext, () => {
            if (valid() && source.current === playback) lostOutput();
          });
          if (audioContext.state === "running") timing?.started();
        } catch (error) {
          const unanswered = waiting.current === pending;
          endWaiting(pending);
          if (valid() && unanswered) callbacks.current.onUnfinished?.(error instanceof VoiceProblem ? error.code : "interrupted");
          if (valid()) stop(safetyEnding.current ? t.safetyStop : error instanceof Error && error.name !== "AbortError" ? error.message : t.connectionLost);
        }
      };
      listening.current = () => { idleSince = Date.now(); listen(); };
      listen();
    } catch (error) {
      if (valid()) stop(error instanceof DOMException && error.name === "NotAllowedError" ? t.permissionDenied : error instanceof Error ? error.message : t.unavailable);
    }
  }

  function interrupt() {
    if (!active.current) return;
    // A safety override must never become a route back into another microphone turn.
    if (safetyEnding.current) { stop(t.safetyStop); return; }
    outputWatch.current?.();
    outputWatch.current = null;
    const playback = source.current;
    source.current = null;
    if (playback) { playback.onended = null; try { playback.stop(); } catch { /* Already ended. */ } }
    // The common listening gate handles a suspended analyser, using this
    // click to try a bounded resume without generating another reply.
    if (muted.current) { needsResume.current = true; setPhase("muted"); return; }
    listening.current?.();
  }

  /**
   * PO 2026-10-22: "буває потрібно відволіктись чи інші фонові шуми, навіщо
   * перевантажувати ШІ розбором контенту та пошуком відповіді, на те чого
   * його не питали" — mute pauses capture WITHOUT ending the session/lease
   * (unlike `stop()`): disables the mic track so no audio reaches the
   * analyser/recorder, and drops anything mid-recording without sending it.
   * `needsResume` remembers whether a listening cycle was paused here (as
   * opposed to muting during "thinking"/"speaking", where the in-flight
   * turn must finish normally and `listen()` itself will wait once reached).
   */
  function toggleMute() {
    if (!active.current) return;
    const next = !muted.current;
    muted.current = next;
    setIsMuted(next);
    // `getTracks()`, not `getAudioTracks()` — the stream is mic-only
    // (`getUserMedia({ audio: {...}, video: false })`), and the existing
    // `onended`/`stop()` wiring above already uses `getTracks()`.
    stream.current?.getTracks().forEach((track) => { track.enabled = !next; });
    if (next) {
      if (phase === "listening" || phase === "recording") {
        outputWatch.current?.();
        outputWatch.current = null;
        const recording = recorder.current;
        recorder.current = null;
        if (recording) {
          recording.onstop = null;
          recording.ondataavailable = null;
          recording.onerror = null;
          try { if (recording.state !== "inactive") recording.stop(); } catch { /* Already stopped by the browser. */ }
        }
        if (detector.current !== null) clearInterval(detector.current);
        detector.current = null;
        needsResume.current = true;
        setPhase("muted");
      }
    } else if (needsResume.current) {
      needsResume.current = false;
      listening.current?.();
    }
  }

  if (hub) return <section aria-label={t.title} className="flex flex-col items-center gap-3 rounded-3xl border-2 border-line bg-surface p-4 text-center">
    <TutorAvatar size="lg" state={AVATAR_STATE[phase]} badge={false} />
    <p className="text-lg font-bold" role="status" aria-live="polite">{notice || t.hubPhases[phase]}</p>
    {phase === "thinking" && waitSeconds >= 12 && <p role="status">{t.waitSlow}</p>}
    <div className="flex flex-wrap justify-center gap-2">
      {policyBlocked && <button type="button" onClick={() => window.location.reload()} className="min-h-12 rounded-full border-2 border-line px-5 font-bold">Оновити сторінку</button>}
      {phase === "idle" ? <button type="button" onClick={() => void start()} className="min-h-14 rounded-full bg-primary px-8 text-lg font-bold text-white transition-transform active:scale-[0.97] disabled:opacity-60">{t.hubStart}</button> : <>
        {phase === "speaking" && !ending && <button type="button" onClick={interrupt} className="min-h-12 rounded-full bg-primary px-5 font-bold text-white">{t.hubInterrupt}</button>}
        {!ending && phase !== "connecting" && <button type="button" onClick={toggleMute} className="min-h-12 rounded-full border-2 border-line px-5 font-bold">{isMuted ? t.unmute : t.mute}</button>}
        <button type="button" onClick={() => stop()} className="min-h-12 rounded-full border-2 border-line px-5 font-bold">{t.hubStop}</button>
      </>}
    </div>
    {phase === "idle" && <p className="text-muted">{t.hubHint}</p>}
  </section>;

  return (
    <section className="my-3 rounded-2xl border border-line bg-surface p-3.5" aria-label={t.title}>
      {phase !== "idle" && (
        <div className="mb-2 flex justify-center">
          <TutorAvatar size="sm" state={AVATAR_STATE[phase]} badge={false} />
        </div>
      )}
      <p className="mb-2 text-sm font-semibold" role="status" aria-live="polite">{notice || t.phases[phase]}</p>
      {phase === "thinking" && <div className="mb-3 text-sm text-muted">
        <p aria-hidden="true">{t.waitElapsed(waitSeconds)}</p>
        {waitSeconds >= 12 && <p role="status">{t.waitSlow}</p>}
      </div>}
      <div className="flex flex-wrap gap-2">
        {policyBlocked && <button type="button" onClick={() => window.location.reload()} className="min-h-12 rounded-2xl border-2 border-line px-4 font-bold">Оновити сторінку</button>}
        {phase === "idle" ? (
          <button type="button" onClick={() => void start()} className="min-h-12 rounded-2xl bg-secondary px-4 font-bold text-white transition-transform active:scale-[0.97]">{t.start}</button>
        ) : <>
          {phase === "speaking" && !ending && <button type="button" onClick={interrupt} className="min-h-12 rounded-2xl border-2 border-line px-4 font-bold transition-transform active:scale-[0.97]">{t.interrupt}</button>}
          {!ending && phase !== "connecting" && <button type="button" onClick={toggleMute} className="min-h-12 rounded-2xl border-2 border-line px-4 font-bold transition-transform active:scale-[0.97]">{isMuted ? t.unmute : t.mute}</button>}
          <button type="button" onClick={() => stop()} className="min-h-12 rounded-2xl border-2 border-line px-4 font-bold transition-transform active:scale-[0.97]">{t.stop}</button>
        </>}
      </div>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={waitingSound} onChange={event => {
          waitingSoundEnabled.current = event.target.checked;
          setWaitingSound(event.target.checked);
          if (!event.target.checked) waiting.current?.stopSound?.();
        }} />
        {t.waitSound}
      </label>
      <p className="text-xs text-muted">{t.waitSoundHint}</p>
      <p className="mt-2 text-xs text-muted">{t.instructions}</p>
    </section>
  );
}
