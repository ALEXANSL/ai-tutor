import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OUTPUT_RECOVERY_MS, resumeVoiceOutput, watchVoiceOutput } from "./outputRecovery";

class FakeOutput extends EventTarget {
  state: AudioContextState = "suspended";
  resume = vi.fn(async () => { this.changeState("running"); });
  changeState(state: AudioContextState) { this.state = state; this.dispatchEvent(new Event("statechange")); }
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("resumeVoiceOutput", () => {
  it.each(["running", "closed"] as const)("does not resume a %s context", async state => {
    const output = new FakeOutput();
    output.state = state;
    expect(await resumeVoiceOutput(output, new AbortController().signal)).toBe(state === "running");
    expect(output.resume).not.toHaveBeenCalled();
  });
  it("does not resume an aborted session", async () => {
    const output = new FakeOutput();
    const controller = new AbortController();
    controller.abort();
    expect(await resumeVoiceOutput(output, controller.signal)).toBe(false);
    expect(output.resume).not.toHaveBeenCalled();
  });
  it("resumes once and clears the timeout", async () => {
    const output = new FakeOutput();
    expect(await resumeVoiceOutput(output, new AbortController().signal)).toBe(true);
    expect(output.resume).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["reject", "throw", "still-suspended"])("cleans up when resume %s", async mode => {
    const output = new FakeOutput();
    output.resume.mockImplementationOnce(() => {
      if (mode === "throw") throw new Error("output unavailable");
      return mode === "reject" ? Promise.reject(new Error("output unavailable")) : Promise.resolve();
    });
    expect(await resumeVoiceOutput(output, new AbortController().signal)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["timeout", "abort"])("settles on %s and ignores late resume", async mode => {
    const output = new FakeOutput();
    const controller = new AbortController();
    let finish!: () => void;
    output.resume.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    const pending = resumeVoiceOutput(output, controller.signal);
    if (mode === "abort") controller.abort();
    else vi.advanceTimersByTime(OUTPUT_RECOVERY_MS);
    expect(await pending).toBe(false);
    output.changeState("running");
    finish();
    await Promise.resolve();
    expect(await pending).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("watchVoiceOutput", () => {
  it("allows recovery and reports a sustained loss only once", () => {
    const output = new FakeOutput();
    output.state = "running";
    const lost = vi.fn();
    watchVoiceOutput(output, lost);
    output.changeState("suspended");
    vi.advanceTimersByTime(OUTPUT_RECOVERY_MS - 1);
    output.changeState("running");
    vi.advanceTimersByTime(OUTPUT_RECOVERY_MS);
    expect(lost).not.toHaveBeenCalled();
    output.changeState("suspended");
    vi.advanceTimersByTime(OUTPUT_RECOVERY_MS);
    expect(lost).toHaveBeenCalledOnce();
    output.changeState("running");
    output.changeState("suspended");
    vi.advanceTimersByTime(OUTPUT_RECOVERY_MS);
    expect(lost).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("marks each interruption synchronously, including one shorter than the detector tick", () => {
    const output = new FakeOutput();
    output.state = "running";
    const lost = vi.fn();
    const interrupted = vi.fn();
    const cleanup = watchVoiceOutput(output, lost, { onInterrupted: interrupted });
    output.changeState("suspended");
    output.changeState("suspended");
    expect(interrupted).toHaveBeenCalledOnce();
    output.changeState("running");
    output.changeState("suspended");
    expect(interrupted).toHaveBeenCalledTimes(2);
    cleanup();
    output.changeState("running");
    output.changeState("suspended");
    vi.runAllTimers();
    expect(interrupted).toHaveBeenCalledTimes(2);
    expect(lost).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels the timer and listener on cleanup", () => {
    const output = new FakeOutput();
    const lost = vi.fn();
    const cleanup = watchVoiceOutput(output, lost);
    cleanup();
    output.changeState("running");
    output.changeState("suspended");
    vi.runAllTimers();
    expect(lost).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("reports an initially closed context without the suspension grace", () => {
    const output = new FakeOutput();
    output.state = "closed";
    const lost = vi.fn();
    watchVoiceOutput(output, lost);
    vi.advanceTimersByTime(0);
    expect(lost).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
