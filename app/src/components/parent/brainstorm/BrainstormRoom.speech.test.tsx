// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { newSession, type BrainstormSession } from "@/lib/brainstorm";
import { BrainstormRoom } from "./BrainstormRoom";

const m = vi.hoisted(() => ({ run: vi.fn(), pause: vi.fn(), say: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/app/actions/brainstorm", () => ({
  runBrainstormRoundAction: m.run, pauseBrainstormAction: m.pause, deleteBrainstormAction: vi.fn(),
}));
vi.mock("@/components/parent/jarvis/useVoice", () => ({
  useDictation: () => ({ listening: false, available: false }),
  useSpeech: () => ({ available: true, say: m.say, stop: vi.fn() }),
}));
vi.mock("@/components/parent/jarvis/useStored", () => ({
  useStored: (key: string) => [key === "jarvis-aloud" ? "1" : "", vi.fn()],
}));
vi.mock("@/components/parent/Sheet", () => ({ Sheet: () => null }));

it.each(["pause", "rename", "leave"])("handles the final reply after %s", async mode => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const previous = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let unmounted = false;
  try {
    const start = newSession("room", "Тема", 1, "2026-12-27T10:00:00Z");
    const revised = { ...start, updatedAt: "2026-12-27T10:00:01Z" };
    const done: BrainstormSession = { ...revised, round: 1, state: "paused", note: "Готово.", updatedAt: "2026-12-27T10:00:02Z" };
    let finish!: () => void;
    m.run.mockReturnValue(new Promise(resolve => { finish = () => resolve({ status: "ok", session: done }); }));
    m.pause.mockResolvedValue({ status: "ok", session: { ...revised, state: "paused" } });
    await act(async () => { root.render(<BrainstormRoom initial={start} known={null} />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(m.run).toHaveBeenCalledOnce();
    await act(async () => {
      if (mode === "leave") { root.unmount(); unmounted = true; }
      else if (mode === "rename") root.render(<BrainstormRoom initial={revised} known={null} />);
      else [...host.querySelectorAll("button")].find(b => b.textContent === "Пауза")!.click();
    });
    await act(async () => { finish(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
    expect(m.say).toHaveBeenCalledTimes(mode === "leave" ? 0 : 1);
    expect(m.run).toHaveBeenCalledOnce();
  } finally {
    if (!unmounted) act(() => root.unmount());
    host.remove();
    HTMLElement.prototype.scrollIntoView = previous;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
