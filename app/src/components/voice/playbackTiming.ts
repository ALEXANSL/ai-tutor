// Local QA only. Keep a bounded window of durations, never the response or its headers.
const phases = ["total", "stt", "reply", "tts"] as const;
type Metric = typeof phases[number] | "toPlayback" | "beforeRequest" | "request" | "afterResponse";
type Sample = Partial<Record<Metric, number>>;
const samples = { phone: [] as Sample[], desktop: [] as Sample[] };

export function summarize(values: number[]) {
  const sorted = values.filter(v => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return null;
  const median = (sorted[Math.floor((n - 1) / 2)]! + sorted[Math.floor(n / 2)]!) / 2;
  return { n, median, p95: sorted[Math.ceil(n * 0.95) - 1]! };
}

export function playbackTiming(lastSound: number) {
  try {
    const device = sessionStorage.getItem("qa.voiceTiming");
    if (device !== "desktop" && device !== "phone") return;
    const sent = performance.now();
    const sample: Sample = { beforeRequest: sent - lastSound };
    let received: number | undefined;
    return {
      response(response: Response) {
        received = performance.now();
        sample.request = received - sent;
        try {
          for (const part of response.headers.get("Server-Timing")?.split(",") ?? []) {
            const match = /^\s*(\w+);dur=(\d+(?:\.\d+)?)\s*$/.exec(part);
            const key = phases.find(p => p === match?.[1]);
            if (key && match && Number.isFinite(Number(match[2]))) sample[key] = Number(match[2]);
          }
        } catch { /* Optional header. */ }
      },
      started() {
        if (received === undefined) return;
        const now = performance.now();
        sample.toPlayback = now - lastSound;
        sample.afterResponse = now - received;
        received = undefined;
        try {
          if (sessionStorage.getItem("qa.voiceTiming") !== device) return;
          const rows = samples[device];
          rows.push(sample);
          if (rows.length > 100) rows.shift();
          const keys: Metric[] = ["toPlayback", "beforeRequest", "request", "afterResponse", ...phases];
          // eslint-disable-next-line no-console -- explicit local QA output, numeric metrics only
          console.table(keys.flatMap(metric => {
            const stats = summarize(rows.map(row => row[metric] ?? NaN));
            return stats ? [{ device, metric, last: sample[metric] ?? null, ...stats }] : [];
          }));
        } catch { /* Diagnostics must never interrupt audio. */ }
      },
    };
  } catch { return; } // Storage may be blocked.
}
