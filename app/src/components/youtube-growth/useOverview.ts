"use client";
import { useCallback, useEffect, useState } from "react";
import type { GrowthError, Kind, Meta, Overview, Period } from "@/lib/youtube-growth/contracts";
import { samePeriod } from "@/lib/youtube-growth/contracts/period";

export interface Failure { code: GrowthError["code"] | "offline"; message: string; retryable: boolean; retryAfterSeconds?: number }
export type Loaded = { state: "loading" } | { state: "failed"; error: Failure } | { state: "ok"; data: Overview; meta: Meta };
const OFFLINE: Failure = { code: "offline", message: "Немає зв’язку із застосунком. Перевір інтернет.", retryable: true };
/** Longer than the server's own 15 seconds for a panel. */
const WAIT_MS = 25_000;

/**
 * Only the answer to the latest question may reach the screen: a new period, channel or refresh cancels
 * the request before it, and an answer about another channel is dropped (Q08).
 */
export function useOverview(kind: Kind, period: Period | null, version: string) {
  const from = period?.from, to = period?.to, key = `${kind}|${from}|${to}|${version}`;
  const [shown, setShown] = useState<{ key: string; round: number; result: Loaded } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!from || !to) return;
    const control = new AbortController();
    const finish = (result: Loaded) => { if (!control.signal.aborted) setShown({ key, round, result }); };
    (async () => {
      try {
        const res = await fetch(`/api/parent/youtube-growth/${kind}/overview?${new URLSearchParams({ from, to })}`, { cache: "no-store", signal: AbortSignal.any([control.signal, AbortSignal.timeout(WAIT_MS)]) });
        const body = await res.json() as { data: Overview; meta: Meta } | { error: GrowthError };
        if ("error" in body) return finish({ state: "failed", error: body.error });
        if (body.data.kind !== kind || !samePeriod(body.data.period, { from, to })) return finish({ state: "failed", error: OFFLINE });
        finish({ state: "ok", ...body });
      } catch { finish({ state: "failed", error: OFFLINE }); }
    })();
    return () => control.abort();
  }, [kind, from, to, key, round]);
  const reload = useCallback(() => setRound(r => r + 1), []);
  const current: Loaded = shown && shown.key === key && shown.round === round ? shown.result : { state: "loading" };
  return { current, reload };
}
