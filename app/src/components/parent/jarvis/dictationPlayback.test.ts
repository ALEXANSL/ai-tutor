// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useDictation, useSpeech } from "./useVoice";

vi.mock("@/components/homework/ListenButton", () => ({
  subscribe: () => () => {}, spokenText: (s: string) => s, ukrainian: () => ({}),
}));
vi.mock("@/components/shared/singleAudioPlayback", () => ({ stopCurrentlyPlaying: vi.fn() }));

it("interrupts playback and excludes delayed replies and stale transcripts during dictation", () => {
  const queue: SpeechSynthesisUtterance[] = [];
  const cancel = vi.fn();
  const deliver = vi.fn();
  const sessions: Mic[] = [];
  class Mic {
    onend!: () => void;
    onresult!: (e: unknown) => void;
    start() { sessions.push(this); }
    abort() { this.onend(); }
    stop() { this.onend(); }
  }
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("SpeechRecognition", Mic);
  vi.stubGlobal("SpeechSynthesisUtterance", class { text: string; constructor(s: string) { this.text = s; } });
  vi.stubGlobal("speechSynthesis", { cancel, speak: (u: SpeechSynthesisUtterance) => queue.push(u) });
  let speech!: ReturnType<typeof useSpeech>;
  let mic!: ReturnType<typeof useDictation>;
  function Probe() {
    const playback = useSpeech();
    const input = useDictation(deliver);
    useLayoutEffect(() => { speech = playback; mic = input; });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  try {
    act(() => root.render(createElement(Probe)));
    act(() => speech.say("Агов! Ось."));
    const start = () => queue[0]!.onstart!({} as SpeechSynthesisEvent);
    act(start);
    expect(speech.motion.read()).toBe("open");
    cancel.mockClear();
    act(() => mic.toggle());
    expect(cancel).toHaveBeenCalledOnce();
    act(() => { start(); speech.say("Пізня відповідь"); });
    expect(queue).toHaveLength(2);
    expect(speech.motion.read()).toBe("rest");
    expect(speech.speaking).toBe(false);
    act(() => mic.toggle());
    act(() => mic.toggle());
    const result = { resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Уроки" } }] };
    act(() => { sessions[0]!.onresult(result); sessions[0]!.onend(); });
    expect(mic.listening).toBe(true);
    expect(deliver).not.toHaveBeenCalled();
    act(() => { sessions[1]!.onresult(result); sessions[1]!.onend(); });
    expect(deliver).toHaveBeenCalledExactlyOnceWith("Уроки");
    act(() => speech.say("Готово"));
    expect(queue).toHaveLength(3);
    const turn = vi.fn();
    act(() => mic.listen(turn));
    act(() => sessions[2]!.onresult(result));
    expect(turn).not.toHaveBeenCalled();
    act(() => sessions[2]!.onend());
    expect(turn).toHaveBeenCalledExactlyOnceWith("Уроки");
    act(() => mic.listen(turn));
    act(() => mic.cancel());
    act(() => sessions[3]!.onend());
    expect(turn).toHaveBeenCalledOnce();
    act(() => mic.listen(turn));
    act(() => sessions[4]!.onend());
    expect(turn).toHaveBeenLastCalledWith("", true);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
