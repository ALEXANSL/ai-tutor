"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface Batch<A> { id: string; answers: A[]; finished: boolean; round?: string }
type Save<P> = (batches: unknown) => Promise<{ ok: true; progress: P } | { ok: false; retry: boolean }>;

/** Answers wait on the device until the server confirms them, so a lost connection or a closed page loses nothing. */
export function useTrainerSync<P, A>(key: string, save: Save<P>, onSaved: (progress: P) => void) {
  const [waiting, setWaiting] = useState(false);
  const busy = useRef(false);
  const saved = useRef(onSaved);
  useEffect(() => { saved.current = onSaved; });
  const memory = useRef<Batch<A>[]>([]);
  const read = useCallback((): Batch<A>[] => {
    try { return JSON.parse(localStorage.getItem(key) ?? "[]") as Batch<A>[]; } catch { return memory.current; }
  }, [key]);
  const write = useCallback((batches: Batch<A>[]) => {
    memory.current = batches;
    try { if (batches.length) localStorage.setItem(key, JSON.stringify(batches)); else localStorage.removeItem(key); } catch { /* private mode: memory only */ }
  }, [key]);

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      for (let batches = read().slice(0, 20); batches.length; batches = read().slice(0, 20)) {
        const result = await save(batches);
        if (!result.ok && result.retry) { setWaiting(true); return; }
        const sent = new Set(batches.map(batch => batch.id));
        const left = read().filter(batch => !sent.has(batch.id));
        write(left);
        if (result.ok && !left.length) saved.current(result.progress);
      }
      setWaiting(false);
    } catch {
      setWaiting(true);
    } finally {
      busy.current = false;
    }
  }, [read, save, write]);

  useEffect(() => {
    const retry = () => void flush();
    retry();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [flush]);

  const send = useCallback((answers: A[], finished: boolean, round?: string) => {
    if (!answers.length && !finished) return;
    write([...read(), { id: crypto.randomUUID(), answers, finished, round }]);
    void flush();
  }, [flush, read, write]);

  return { send, waiting };
}
