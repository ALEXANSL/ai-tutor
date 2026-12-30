// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceTurn } from "@/lib/voice";
import { VoiceConversation } from "./VoiceConversation";
import { OUTPUT_RECOVERY_MS } from "./outputRecovery";

const waitFeedback = vi.hoisted(() => ({ play: vi.fn(), stop: vi.fn() }));
vi.mock("./waitingFeedback", () => ({ playWaitingFeedback: waitFeedback.play }));
vi.mock("@/components/shared/singleAudioPlayback", () => ({ stopCurrentlyPlaying: vi.fn() }));

const onTurn = vi.fn();
const onActiveChange = vi.fn();
const fetchMock = vi.fn();
const microphone = vi.fn();
const track = { stop: vi.fn(), onended: null as (() => void) | null, enabled: true };
const mic = { getTracks: () => [track] };
let volume = 0;
let detectorThrows = false;
let recorderThrows = false;
let initialAudioState: AudioContextState = "running";
let initialAudioResume: (() => Promise<void>) | undefined;
const sources: MockSource[] = [];
const contexts: MockAudioContext[] = [];
const recordings: MockRecorder[] = [];

class MockSource {
  buffer: unknown;
  onended: (() => void) | null = null;
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}
class MockAudioContext extends EventTarget {
  state: AudioContextState = initialAudioState;
  changeState(state: AudioContextState) { this.state = state; this.dispatchEvent(new Event("statechange")); }
  destination = {};
  resume = vi.fn(async () => { await initialAudioResume?.(); this.changeState("running"); });
  close = vi.fn().mockResolvedValue(undefined);
  decodeAudioData = vi.fn().mockResolvedValue({ duration: 1 });
  createMediaStreamSource = vi.fn(() => ({ connect: vi.fn() }));
  createAnalyser = vi.fn(() => ({
    fftSize: 1024,
    getFloatTimeDomainData: (samples: Float32Array) => {
      if (detectorThrows) throw new Error("Audio hardware lost");
      samples.fill(volume);
    },
  }));
  createBufferSource = vi.fn(() => {
    const source = new MockSource();
    sources.push(source);
    return source;
  });
  constructor() { super(); contexts.push(this); }
}
class MockRecorder {
  static isTypeSupported = vi.fn(() => true);
  state: "recording" | "inactive" = "inactive";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start = vi.fn(() => { this.state = "recording"; });
  stop = vi.fn(() => {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["recorded voice"], { type: "audio/webm" }) });
    this.onstop?.();
  });
  constructor() {
    if (recorderThrows) throw new Error("Recorder unavailable");
    recordings.push(this);
  }
}
const lease = { id: "voice-session", expiresAt: "2026-10-21T12:01:00Z" };
const answer: VoiceTurn = {
  text: "Чому небо блакитне?",
  message: { id: "reply", author: "ai", content: "Це через розсіювання світла.", createdAt: "2026-10-21T12:00:00Z" },
  audio: { audioBase64: "AAAA", mimeType: "audio/mpeg" },
};
function response(data: unknown) { return { ok: true, json: async () => data } as Response; }
function sessionBodies() {
  return fetchMock.mock.calls.filter(([url]) => url === "/api/voice/session").map(([, options]) => JSON.parse(options.body));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
let container: HTMLDivElement;
let root: Root | null;
let mediaDescriptor: PropertyDescriptor | undefined;
let visibilityDescriptor: PropertyDescriptor | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T12:00:00Z"));
  waitFeedback.stop.mockReset();
  waitFeedback.play.mockReset().mockReturnValue(waitFeedback.stop);
  onTurn.mockReset();
  onActiveChange.mockReset();
  fetchMock.mockReset();
  track.stop.mockReset();
  track.onended = null;
  track.enabled = true;
  volume = 0;
  detectorThrows = false;
  recorderThrows = false;
  initialAudioState = "running";
  initialAudioResume = undefined;
  sources.length = 0;
  contexts.length = 0;
  recordings.length = 0;
  microphone.mockReset().mockResolvedValue(mic);
  mediaDescriptor = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  visibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: microphone } });
  vi.stubGlobal("AudioContext", MockAudioContext);
  vi.stubGlobal("MediaRecorder", MockRecorder);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (url: string) => response(url === "/api/voice/turn" ? answer : lease));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<VoiceConversation target={{ kind: "course", refTable: "course_v2_screens", refId: "screen-1" }} onTurn={onTurn} onActiveChange={onActiveChange} />));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
  if (mediaDescriptor) Object.defineProperty(navigator, "mediaDevices", mediaDescriptor);
  else Reflect.deleteProperty(navigator, "mediaDevices");
  if (visibilityDescriptor) Object.defineProperty(document, "visibilityState", visibilityDescriptor);
  else Reflect.deleteProperty(document, "visibilityState");
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function button(text: string) {
  return [...container.querySelectorAll("button")].find((candidate) => candidate.textContent === text);
}
async function click(text: string) {
  const found = button(text);
  if (!found) throw new Error(`Missing button ${text}`);
  await act(async () => { found.click(); });
}
async function start() { await click("🎙 Поговорити голосом"); }
// UI/UX decision 2026-10-22: sound feedback now defaults OFF (opt-in), so
// tests exercising the acknowledgement-sound behaviour must enable it first.
async function enableWaitingSound() {
  const toggle = container.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  await act(async () => { toggle.click(); });
}
async function utterance() {
  volume = 0.1;
  await act(async () => { vi.advanceTimersByTime(160); });
  volume = 0;
  await act(async () => { vi.advanceTimersByTime(1000); });
}

describe("VoiceConversation microphone and session lifecycle", () => {
  it.each([
    { first: 800, gap: 0, second: 0, wait: 960 },
    // A child's first thinking pause must not split a question into two paid turns.
    { first: 1200, gap: 800, second: 800, wait: 960 },
    { first: 160, gap: 0, second: 0, wait: 960 },
    { first: 480, gap: 480, second: 800, wait: 960 },
  ])("finishes after $wait ms of quiet (first=$first, gap=$gap)", async ({ first, gap, second, wait }) => {
    await start();
    const sample = async (level: number, ms: number) => {
      volume = level;
      await act(async () => { vi.advanceTimersByTime(ms); });
    };
    const turns = () => fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn");
    await sample(0.1, first);
    if (gap) await sample(0, gap);
    if (second) await sample(0.1, second);
    await sample(0, wait - 80);
    expect(turns()).toHaveLength(0);
    await sample(0, 80);
    expect(turns()).toHaveLength(1);
  });

  it("times playback of the reply only, including the silence detector delay", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => "phone" });
    const table = vi.spyOn(console, "table").mockImplementation(() => {});
    try {
      const pending = deferred<Response>();
      fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
      await start();
      await enableWaitingSound();
      await utterance();
      await act(async () => { vi.advanceTimersByTime(1400); });
      expect(waitFeedback.play).toHaveBeenCalledOnce();
      expect(table).not.toHaveBeenCalled();
      await act(async () => { pending.resolve(response(answer)); });
      expect(table).toHaveBeenCalledOnce();
      expect(table.mock.calls[0]![0][0]).toMatchObject({ metric: "toPlayback", last: 2400 });
    } finally { table.mockRestore(); }
  });

  it("acknowledges a slow answer once, keeps the microphone paused, then stops feedback before the real answer", async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await enableWaitingSound();
    await utterance();
    await act(async () => { vi.advanceTimersByTime(1100); });
    expect(waitFeedback.play).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(waitFeedback.play).toHaveBeenCalledExactlyOnceWith(contexts[0], "Добре, обміркую відповідь.");
    expect(recordings).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(10_800); });
    expect(waitFeedback.play).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Готую відповідь · 12 с");
    expect(container.textContent).toContain("Повторювати запитання зараз не потрібно");
    await act(async () => { pending.resolve(response(answer)); });
    expect(waitFeedback.stop).toHaveBeenCalledOnce();
    expect(sources).toHaveLength(1);
    expect(waitFeedback.stop.mock.invocationCallOrder[0]).toBeLessThan(sources[0]!.start.mock.invocationCallOrder[0]!);
    expect(container.textContent).not.toContain("Готую відповідь ·");
  });

  it("does not produce a delayed acknowledgement after cancellation", async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await enableWaitingSound();
    await utterance();
    await click("Завершити голос");
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(waitFeedback.play).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["pagehide", "lesson-navigation", "visibilitychange"])("cancels active waiting sound and all timers on %s", async event => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await enableWaitingSound();
    await utterance();
    await act(async () => { vi.advanceTimersByTime(1200); });
    expect(waitFeedback.play).toHaveBeenCalledOnce();
    if (event === "visibilitychange") {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      act(() => { document.dispatchEvent(new Event(event)); });
    } else act(() => { window.dispatchEvent(new Event(event)); });
    expect(waitFeedback.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { pending.resolve(response(answer)); });
    expect(sources).toHaveLength(0);
  });

  it("lets the child silence waiting feedback without cancelling the answer", async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await enableWaitingSound();
    await utterance();
    await act(async () => { vi.advanceTimersByTime(1200); });
    const toggle = container.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    await act(async () => { toggle.click(); });
    expect(toggle.checked).toBe(false);
    expect(waitFeedback.stop).toHaveBeenCalledOnce();
    await act(async () => { pending.resolve(response(answer)); });
    expect(onTurn).toHaveBeenCalledWith(answer);
    expect(sources[0]!.start).toHaveBeenCalledOnce();
  });

  it("does not let an old cancelled response clear the next turn's waiting feedback", async () => {
    const old = deferred<Response>();
    const next = deferred<Response>();
    let turn = 0;
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? (++turn === 1 ? old.promise : next.promise) : Promise.resolve(response(lease)));
    await start();
    await enableWaitingSound();
    await utterance();
    await click("Завершити голос");
    await start();
    // waitingSoundEnabled is a UI preference, not session state — "Завершити
    // голос" above does not reset it, so it is still on from enableWaitingSound() above.
    await utterance();
    await act(async () => { old.resolve(response(answer)); });
    await act(async () => { vi.advanceTimersByTime(1200); });
    expect(waitFeedback.play).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Обмірковую відповідь");
    expect(onTurn).not.toHaveBeenCalled();
    await click("Завершити голос");
  });

  it("keeps text available without starting a lease when the browser cannot record", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    await start();
    expect(container.textContent).toContain("У цьому браузері голос недоступний");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(microphone).not.toHaveBeenCalled();
    expect(onActiveChange).not.toHaveBeenCalled();
  });

  it("does not open the microphone when authentication redirects the lease request to HTML", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => { throw new SyntaxError("Unexpected HTML"); } });
    await start();
    expect(microphone).not.toHaveBeenCalled();
    expect(contexts[0]!.close).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Зараз голос недоступний");
    expect(onActiveChange).toHaveBeenLastCalledWith(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes the lease and audio context after microphone permission is denied", async () => {
    microphone.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
    await start();
    expect(container.textContent).toContain("Дозволь доступ до мікрофона");
    expect(contexts[0]!.close).toHaveBeenCalledOnce();
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(onActiveChange.mock.calls.map(([active]) => active)).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops microphone, recorder, context and timers when explicitly ended", async () => {
    await start();
    expect(recordings).toHaveLength(1);
    expect(container.textContent).toContain("Слухаю тебе");
    await click("Завершити голос");
    expect(track.stop).toHaveBeenCalledOnce();
    expect(recordings[0]!.stop).toHaveBeenCalledOnce();
    expect(contexts[0]!.close).toHaveBeenCalledOnce();
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(vi.getTimerCount()).toBe(0);
    const requests = fetchMock.mock.calls.length;
    await act(async () => { vi.advanceTimersByTime(65_000); });
    expect(fetchMock).toHaveBeenCalledTimes(requests);
    expect(onTurn).not.toHaveBeenCalled();
  });

  it("releases a late microphone stream after unmount without producing a turn", async () => {
    const pending = deferred<typeof mic>();
    microphone.mockReturnValueOnce(pending.promise);
    await start();
    act(() => { root!.unmount(); root = null; });
    await act(async () => { pending.resolve(mic); });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(contexts[0]!.close).toHaveBeenCalledOnce();
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(recordings).toHaveLength(0);
    expect(onTurn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes a late server lease when stop happened before the lease request completed", async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementationOnce(() => pending.promise);
    await start();
    const signal = fetchMock.mock.calls[0]![1].signal as AbortSignal;
    await click("Завершити голос");
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { pending.resolve(response(lease)); });
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(microphone).not.toHaveBeenCalled();
    expect(onTurn).not.toHaveBeenCalled();
  });

  it("returns to idle and releases the old microphone when the chat target changes", async () => {
    await start();
    await act(async () => {
      root!.render(<VoiceConversation target={{ kind: "course", refTable: "course_v2_screens", refId: "screen-2" }} onTurn={onTurn} onActiveChange={onActiveChange} />);
    });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(button("🎙 Поговорити голосом")).toBeDefined();
    expect(button("Завершити голос")).toBeUndefined();
    expect(container.textContent).toContain("Голос вимкнено");
    expect(onActiveChange).toHaveBeenLastCalledWith(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["pagehide", "visibilitychange", "lesson-navigation"])("stops the microphone on background/navigation (%s)", async (event) => {
    await start();
    if (event === "visibilitychange") {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      act(() => { document.dispatchEvent(new Event(event)); });
    } else act(() => { window.dispatchEvent(new Event(event)); });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Голосову розмову зупинено");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops before another voice panel opens a microphone", async () => {
    await start();
    act(() => { window.dispatchEvent(new CustomEvent("lesson-voice-start", { detail: "another-panel" })); });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes the session after 60 seconds of silence without sending audio to a paid endpoint", async () => {
    await start();
    await act(async () => { vi.advanceTimersByTime(60_100); });
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/voice/turn")).toBe(false);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Зробімо паузу");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["detector", "recorder"])("cleans up if the %s fails after the microphone started", async (failure) => {
    if (failure === "recorder") recorderThrows = true;
    await start();
    if (failure === "detector") {
      detectorThrows = true;
      await act(async () => { vi.advanceTimersByTime(80); });
    }
    expect(track.stop).toHaveBeenCalledOnce();
    expect(contexts[0]!.close).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Зараз голос недоступний");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds a stuck audio unlock before starting a lease or microphone", async () => {
    initialAudioState = "suspended";
    initialAudioResume = () => new Promise<void>(() => {});
    await start();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(microphone).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
    expect(contexts[0]!.close).toHaveBeenCalledOnce();
    expect(button("🎙 Поговорити голосом")).toBeDefined();
    expect(onActiveChange).toHaveBeenLastCalledWith(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("recovers suspended sound before playing the already-saved reply", async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await utterance();
    contexts[0]!.changeState("suspended");
    await act(async () => { pending.resolve(response(answer)); });
    expect(contexts[0]!.resume).toHaveBeenCalledOnce();
    expect(onTurn).toHaveBeenCalledExactlyOnceWith(answer);
    expect(sources[0]!.start).toHaveBeenCalledOnce();
    act(() => { sources[0]!.onended?.(); });
    expect(recordings).toHaveLength(2);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
  });

  it.each(["timeout", "stop"])("retains text and ignores late sound recovery after %s", async (mode) => {
    const pending = deferred<Response>();
    const resume = deferred<void>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await utterance();
    contexts[0]!.changeState("suspended");
    contexts[0]!.resume.mockImplementationOnce(() => resume.promise);
    await act(async () => { pending.resolve(response(answer)); });
    expect(onTurn).toHaveBeenCalledExactlyOnceWith(answer);
    expect(sources).toHaveLength(0);
    if (mode === "timeout") await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
    else await click("Завершити голос");
    expect(track.stop).toHaveBeenCalledOnce();
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(button("🎙 Поговорити голосом")).toBeDefined();
    await act(async () => { contexts[0]!.changeState("running"); resume.resolve(); });
    expect(sources).toHaveLength(0);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("tolerates a short OS interruption but ends a sustained stalled playback", async () => {
    await start();
    await utterance();
    act(() => { contexts[0]!.changeState("suspended"); });
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS - 1); });
    act(() => { contexts[0]!.changeState("running"); });
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
    expect(track.stop).not.toHaveBeenCalled();
    expect(sources[0]!.stop).not.toHaveBeenCalled();
    act(() => { contexts[0]!.changeState("suspended"); });
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(onTurn).toHaveBeenCalledExactlyOnceWith(answer);
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cleans pending output recovery when the child ends playback", async () => {
    await start();
    await utterance();
    act(() => { contexts[0]!.changeState("suspended"); });
    await click("Завершити голос");
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
  });

  it.each(["listening", "recording"])("bounds a frozen analyser while %s without submitting audio", async (when) => {
    await start();
    if (when === "recording") {
      volume = 0.1;
      await act(async () => { vi.advanceTimersByTime(160); });
    }
    // Even if the analyser would return a loud, stale sample, don't read it.
    act(() => { contexts[0]!.changeState("suspended"); });
    detectorThrows = true;
    volume = 0.1;
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS - 1); });
    expect(track.stop).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Зараз голос недоступний");
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(0);
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops the interrupted phrase and its tail, then sends exactly one fresh phrase after quiet", async () => {
    await start();
    volume = 0.1;
    await act(async () => { vi.advanceTimersByTime(160); });
    act(() => { contexts[0]!.changeState("suspended"); });
    await act(async () => { vi.advanceTimersByTime(800); });
    act(() => { contexts[0]!.changeState("running"); });
    await act(async () => { vi.advanceTimersByTime(1200); });
    expect(recordings).toHaveLength(2);
    expect(container.textContent).toContain("Не вдалося розчути");
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(0);
    volume = 0;
    await act(async () => { vi.advanceTimersByTime(480); });
    expect(recordings).toHaveLength(3);
    await utterance();
    expect(onTurn).toHaveBeenCalledExactlyOnceWith(answer);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
  });

  it("does not open a recorder when unmute must first recover the audio context", async () => {
    await start();
    await click("🔇 Мікрофон на паузу");
    act(() => { contexts[0]!.changeState("suspended"); });
    // A deliberate mute must stay a mute, not a timeout or an automatic resume.
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS + 100); });
    expect(track.stop).not.toHaveBeenCalled();
    expect(track.enabled).toBe(false);
    expect(contexts[0]!.resume).not.toHaveBeenCalled();
    const resume = deferred<void>();
    contexts[0]!.resume.mockImplementationOnce(() => resume.promise);
    await click("🎙 Увімкнути мікрофон");
    expect(recordings).toHaveLength(1);
    expect(container.textContent).toContain("Підключаю голос");
    await act(async () => { contexts[0]!.changeState("running"); resume.resolve(); });
    expect(recordings).toHaveLength(2);
    expect(container.textContent).toContain("Слухаю тебе");
    await utterance();
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
  });

  it.each(["timeout", "stop"])("cleans up unmute recovery after %s and ignores its late result", async mode => {
    await start();
    await click("🔇 Мікрофон на паузу");
    act(() => { contexts[0]!.changeState("suspended"); });
    const resume = deferred<void>();
    contexts[0]!.resume.mockImplementationOnce(() => resume.promise);
    await click("🎙 Увімкнути мікрофон");
    if (mode === "timeout") await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
    else await click("Завершити голос");
    expect(track.stop).toHaveBeenCalledOnce();
    expect(sessionBodies()).toContainEqual({ id: lease.id, action: "stop" });
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { contexts[0]!.changeState("running"); resume.resolve(); });
    expect(recordings).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(0);
  });

  it("cancels the capture watchdog when the child mutes during a suspension", async () => {
    await start();
    act(() => { contexts[0]!.changeState("suspended"); });
    await click("🔇 Мікрофон на паузу");
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS * 2); });
    expect(track.stop).not.toHaveBeenCalled();
    expect(track.enabled).toBe(false);
    expect(recordings).toHaveLength(1);
    await click("🎙 Увімкнути мікрофон");
    expect(recordings).toHaveLength(2);
    expect(contexts[0]!.resume).toHaveBeenCalledOnce();
    await click("Завершити голос");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["success", "timeout"])("bounds interruption into a suspended analyser (%s)", async mode => {
    await start();
    await utterance();
    act(() => { contexts[0]!.changeState("suspended"); });
    const resume = deferred<void>();
    contexts[0]!.resume.mockImplementationOnce(() => resume.promise);
    await click("Перебити і говорити");
    expect(recordings).toHaveLength(1);
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
    if (mode === "success") {
      await act(async () => { contexts[0]!.changeState("running"); resume.resolve(); });
      expect(recordings).toHaveLength(2);
      expect(track.stop).not.toHaveBeenCalled();
    } else {
      await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
      expect(recordings).toHaveLength(1);
      expect(track.stop).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    }
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
  });

  it("ignores a delayed stop event from an abandoned recorder after unmute", async () => {
    await start();
    const oldStop = recordings[0]!.onstop!;
    await click("🔇 Мікрофон на паузу");
    await click("🎙 Увімкнути мікрофон");
    expect(recordings).toHaveLength(2);
    act(() => { oldStop(); });
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(0);
    await utterance();
    expect(onTurn).toHaveBeenCalledExactlyOnceWith(answer);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
  });

  it("preserves an in-flight reply during a long OS suspension (no early cancellation)", async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await utterance();
    act(() => { contexts[0]!.changeState("suspended"); });
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS * 2); });
    expect(track.stop).not.toHaveBeenCalled();
    expect(onTurn).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(response(answer)); });
    expect(onTurn).toHaveBeenCalledExactlyOnceWith(answer);
    expect(sources[0]!.start).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn")).toHaveLength(1);
  });

  it("preserves the urgent safety notice if playback stalls", async () => {
    const urgent = { ...answer, endConversation: true };
    fetchMock.mockImplementation(async (url: string) => response(url === "/api/voice/turn" ? urgent : lease));
    await start();
    await utterance();
    act(() => { contexts[0]!.changeState("suspended"); });
    await act(async () => { vi.advanceTimersByTime(OUTPUT_RECOVERY_MS); });
    expect(onTurn).toHaveBeenCalledExactlyOnceWith(urgent);
    expect(container.textContent).toContain("зараз піди й поговори з татом");
    expect(recordings).toHaveLength(1);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("plays the saved answer and supports a button interruption before listening again", async () => {
    await start();
    await utterance();
    expect(onTurn).toHaveBeenCalledWith(answer);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.start).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Репетитор відповідає");
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(waitFeedback.play).not.toHaveBeenCalled();
    await click("Перебити і говорити");
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
    expect(recordings).toHaveLength(2);
    expect(container.textContent).toContain("Слухаю тебе");
  });

  it("does not label a normally ended session as a personal safety emergency", async () => {
    const inactive = { ...answer, audio: null, endConversation: true, endReason: "inactive" };
    fetchMock.mockImplementation(async (url: string) => response(url === "/api/voice/turn" ? inactive : lease));
    await start();
    await utterance();
    expect(container.textContent).toContain("Розмову завершено.");
    expect(container.textContent).not.toContain("зараз піди й поговори з татом");
    expect(recordings).toHaveLength(1);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(sources).toHaveLength(0);
  });

  it("cannot interrupt an urgent safety reply to resume the conversation", async () => {
    const urgent = { ...answer, endConversation: true };
    fetchMock.mockImplementation(async (url: string) => response(url === "/api/voice/turn" ? urgent : lease));
    await start();
    await utterance();
    expect(onTurn).toHaveBeenCalledWith(urgent);
    expect(button("Перебити і говорити")).toBeUndefined();
    expect(sources).toHaveLength(1);
    act(() => { sources[0]!.onended?.(); });
    expect(recordings).toHaveLength(1);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("зараз піди й поговори з татом");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("mutes mid-listening without sending the dropped recording, then resumes a fresh one on unmute", async () => {
    await start();
    expect(recordings).toHaveLength(1);
    await click("🔇 Мікрофон на паузу");
    expect(track.enabled).toBe(false);
    expect(recordings[0]!.stop).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Мікрофон на паузі");
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/voice/turn")).toBe(false);
    await click("🎙 Увімкнути мікрофон");
    expect(track.enabled).toBe(true);
    expect(recordings).toHaveLength(2);
    expect(container.textContent).toContain("Слухаю тебе");
  });

  it("keeps a reply playing while muted and waits (without a new recording) once it ends", async () => {
    await start();
    await utterance();
    expect(container.textContent).toContain("Репетитор відповідає");
    await click("🔇 Мікрофон на паузу");
    expect(track.enabled).toBe(false);
    expect(container.textContent).toContain("Репетитор відповідає");
    act(() => { sources[0]!.onended?.(); });
    expect(recordings).toHaveLength(1);
    expect(container.textContent).toContain("Мікрофон на паузі");
    await click("🎙 Увімкнути мікрофон");
    expect(recordings).toHaveLength(2);
  });

  it("does not resume listening on interrupt while muted", async () => {
    await start();
    await utterance();
    await click("🔇 Мікрофон на паузу");
    await click("Перебити і говорити");
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
    expect(recordings).toHaveLength(1);
    expect(container.textContent).toContain("Мікрофон на паузі");
    await click("🎙 Увімкнути мікрофон");
    expect(recordings).toHaveLength(2);
  });

  it("resets mute state when the session ends", async () => {
    await start();
    await click("🔇 Мікрофон на паузу");
    await click("Завершити голос");
    await start();
    expect(button("🔇 Мікрофон на паузу")).toBeDefined();
    expect(button("🎙 Увімкнути мікрофон")).toBeUndefined();
  });

  it("ignores a late turn response after stop and never starts playback", async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation((url: string) => url === "/api/voice/turn" ? pending.promise : Promise.resolve(response(lease)));
    await start();
    await utterance();
    expect(container.textContent).toContain("Обмірковую відповідь");
    await click("Завершити голос");
    await act(async () => { pending.resolve(response(answer)); });
    expect(onTurn).not.toHaveBeenCalled();
    expect(sources).toHaveLength(0);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("explains a document-policy block before opening a lease or asking for microphone access", async () => {
  const previous = Object.getOwnPropertyDescriptor(document, "featurePolicy");
  Object.defineProperty(document, "featurePolicy", { configurable: true, value: { allowsFeature: () => false } });
  try {
    await start(); expect(fetchMock).not.toHaveBeenCalled(); expect(microphone).not.toHaveBeenCalled(); expect(contexts).toHaveLength(0);
    expect(container.textContent).toContain("Ця сторінка блокує мікрофон"); expect(button("Оновити сторінку")).toBeDefined();
    expect(onActiveChange).not.toHaveBeenCalled();
  } finally { if (previous) Object.defineProperty(document, "featurePolicy", previous); else Reflect.deleteProperty(document, "featurePolicy"); }
});

it("does not offer mute while the connection has not opened a microphone yet", async () => {
  const pending = deferred<Response>(); fetchMock.mockImplementationOnce(() => pending.promise);
  await start(); expect(container.textContent).toContain("Підключаю голос"); expect(button("🔇 Мікрофон на паузу")).toBeUndefined(); expect(button("Завершити голос")).toBeDefined();
  await act(async () => { pending.resolve(response(lease)); }); expect(button("🔇 Мікрофон на паузу")).toBeDefined();
});

describe("Child Hub T14 · narrated lesson", () => {
  const deck = { kind: "deck" as const, deckId: "d", slide: 1, contentVersion: "v" };
  const unfinished = vi.fn();
  beforeEach(() => unfinished.mockReset());
  const press = async (text: string) => { await act(async () => { [...container.querySelectorAll("button")].find(b => b.textContent?.includes(text))!.click(); await vi.advanceTimersByTimeAsync(0); }); };
  async function phrase() { volume = 0.1; await act(async () => { await vi.advanceTimersByTimeAsync(200); }); volume = 0; await act(async () => { await vi.advanceTimersByTimeAsync(1_100); }); }
  const turns = () => fetchMock.mock.calls.filter(([url]) => url === "/api/voice/turn").map(([, init]) => (init as { body: FormData }).body.get("turnId"));
  it("does not open the microphone before her press and gives each phrase its own id", async () => {
    act(() => root!.render(<VoiceConversation hub target={deck} onTurn={onTurn} onUnfinished={unfinished} />));
    expect(microphone).not.toHaveBeenCalled();
    await press("Почати розмову"); await phrase();
    act(() => sources[0]!.onended?.()); await phrase();
    expect(turns()).toHaveLength(2); expect(new Set(turns()).size).toBe(2); expect(turns()[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(unfinished).not.toHaveBeenCalled();
  });
  it("reports a phrase whose answer was cut off and a refusal by its code", async () => {
    act(() => root!.render(<VoiceConversation hub target={deck} onTurn={onTurn} onUnfinished={unfinished} />));
    fetchMock.mockImplementation(async (url: string) => url === "/api/voice/turn" ? new Promise(() => {}) : response(lease));
    await press("Почати розмову"); await phrase(); await press("Закінчити");
    expect(unfinished).toHaveBeenLastCalledWith("interrupted"); expect(track.stop).toHaveBeenCalled();
    fetchMock.mockImplementation(async (url: string) => url === "/api/voice/turn" ? { ok: false, json: async () => ({ error: "voice_content_changed", message: "Урок оновлено." }) } as Response : response(lease));
    await press("Почати розмову"); await phrase();
    expect(unfinished).toHaveBeenLastCalledWith("voice_content_changed"); expect(unfinished).toHaveBeenCalledTimes(2);
  });
});

