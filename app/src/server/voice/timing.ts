// One instance per request. Only constant metric names and durations go on the wire.
type Phase = "auth" | "upload" | "actor" | "access" | "stt" | "context" | "reply" | "tts" | "release";
export function voiceTiming(now = () => performance.now()) {
  const started = now();
  const elapsed = new Map<Phase, number>();
  async function measure<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
    const start = now();
    try { return await run(); }
    finally { elapsed.set(phase, (elapsed.get(phase) ?? 0) + Math.max(0, now() - start)); }
  }
  function header() {
    return [...Array.from(elapsed, ([name, ms]) => name + ";dur=" + ms.toFixed(1)),
      "total;dur=" + Math.max(0, now() - started).toFixed(1)].join(", ");
  }
  return { measure, header };
}
