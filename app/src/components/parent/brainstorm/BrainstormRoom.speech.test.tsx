// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { newSession, type BrainstormSession } from "@/lib/brainstorm";
import { BrainstormRoom } from "./BrainstormRoom";

const m = vi.hoisted(() => ({ run: vi.fn(), pause: vi.fn(), resume: vi.fn(), say: vi.fn(), dictate: vi.fn<(said: string) => void>() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/app/actions/brainstorm", () => ({
  continueBrainstormAction: m.resume, runBrainstormRoundAction: m.run, pauseBrainstormAction: m.pause, deleteBrainstormAction: vi.fn(),
}));
vi.mock("@/components/parent/jarvis/useVoice", () => ({
  useDictation: (onText: (said: string) => void) => {
    m.dictate.mockImplementation(onText);
    return { listening: false, available: false };
  },
  useSpeech: () => ({ available: true, say: m.say, stop: vi.fn() }),
}));
vi.mock("@/components/parent/jarvis/useStored", async () => {
  const { useState } = await import("react");
  return { useStored: (key: string) => useState(key === "jarvis-aloud" ? "1" : "") };
});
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

it("starts the selected cycle with explicit hypothesis permission in one click", async () => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const previous = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    const start: BrainstormSession = {
      ...newSession("room", "Який курс зробити першим?", 3, "2026-12-27T10:00:00Z"),
      state: "paused", note: "Підготовка до раунду · бракує даних.",
    };
    m.resume.mockResolvedValue({ status: "ok", session: { ...start, note: undefined, hypotheses: true, updatedAt: "2026-12-27T10:00:01Z" } });
    await act(async () => { root.render(<BrainstormRoom initial={start} known={null} />); });
    await act(async () => { host.querySelector<HTMLInputElement>('input[name="rounds-preflight"][value="7"]')!.click(); });
    const button = [...host.querySelectorAll("button")].find(b => b.textContent === "Обговорити з тим, що є · 7 раундів");
    expect(button).toBeDefined();
    await act(async () => { button!.click(); });
    expect(m.resume).toHaveBeenCalledExactlyOnceWith("room", "", 7, true);
    expect(m.run).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
    HTMLElement.prototype.scrollIntoView = previous;
    vi.unstubAllGlobals();
  }
});

it.each(["typed", "dictated", "recheck", "ordinary"] as const)("handles %s messages at the evidence gate without implicit submission", async mode => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const previous = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    const preflight = mode !== "ordinary";
    const start: BrainstormSession = {
      ...newSession("room", "Який наступний курс нам робити?", 3, "2026-12-27T10:00:00Z"),
      round: preflight ? 0 : 1,
      state: "paused", note: preflight ? "Підготовка до раунду · бракує даних." : "Пауза.",
    };
    const hypotheses = preflight && mode !== "recheck";
    m.resume.mockResolvedValue({
      status: "ok",
      session: { ...start, note: undefined, ...(hypotheses ? { hypotheses: true } : {}), updatedAt: "2026-12-27T10:00:01Z" },
    });
    await act(async () => { root.render(<BrainstormRoom initial={start} known={null} />); });
    if (preflight) {
      expect(host.textContent).toContain("Надіслати = дозволити обговорення гіпотез.");
      await act(async () => { host.querySelector<HTMLInputElement>('input[name="rounds-preflight"][value="5"]')!.click(); });
    }
    const message = "Так, обговорюйте";
    const input = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Повідомлення асистенту"]')!;
    if (mode === "dictated") {
      await act(async () => { m.dictate(message); });
    } else if (mode !== "recheck") {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, message);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    expect(m.resume).not.toHaveBeenCalled();
    expect(m.run).not.toHaveBeenCalled();
    const button = mode === "recheck"
      ? [...host.querySelectorAll("button")].find(b => b.textContent === "Перевірити додані матеріали")!
      : host.querySelector<HTMLButtonElement>('button[aria-label="Надіслати"]')!;
    expect(button.disabled).toBe(false);
    await act(async () => { button.click(); });
    expect(m.resume).toHaveBeenCalledExactlyOnceWith("room", mode === "recheck" ? "" : message, preflight ? 5 : 3, hypotheses);
    expect(m.run).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
    HTMLElement.prototype.scrollIntoView = previous;
    vi.unstubAllGlobals();
  }
});
