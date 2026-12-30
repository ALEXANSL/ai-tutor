// Local Web Audio safeguards. A suspended context can leave a buffer scheduled
// forever (no onended), even after a successful text/audio response.
export const OUTPUT_RECOVERY_MS = 1800;
type Output = Pick<AudioContext, "state" | "resume" | "addEventListener" | "removeEventListener">;

/** Resume once, without spending another model call. Cancellation also releases the timer. */
export function resumeVoiceOutput(output: Output, signal: AbortSignal, graceMs = OUTPUT_RECOVERY_MS): Promise<boolean> {
  if (signal.aborted || output.state === "closed") return Promise.resolve(false);
  if (output.state === "running") return Promise.resolve(true);
  return new Promise(resolve => {
    let settled = false;
    const finish = (running: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      resolve(running);
    };
    const abort = () => finish(false);
    const timer = setTimeout(abort, graceMs);
    signal.addEventListener("abort", abort, { once: true });
    try {
      void output.resume().then(() => finish(!signal.aborted && output.state === "running"), abort);
    } catch {
      abort();
    }
  });
}

/** Let short OS interruptions recover naturally; bound loss while capturing or playing. */
export function watchVoiceOutput(
  output: Output,
  onLost: () => void,
  { graceMs = OUTPUT_RECOVERY_MS, onInterrupted }: { graceMs?: number; onInterrupted?: () => void } = {},
): () => void {
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const cleanup = () => {
    live = false;
    clear();
    output.removeEventListener("statechange", changed);
  };
  const changed = () => {
    if (!live) return;
    if (output.state === "running") { clear(); return; }
    if (timer !== undefined) return;
    onInterrupted?.();
    timer = setTimeout(() => {
      if (!live) return;
      clear();
      if (output.state === "running") return;
      cleanup();
      onLost();
    }, output.state === "closed" ? 0 : graceMs);
  };
  output.addEventListener("statechange", changed);
  changed();
  return cleanup;
}
