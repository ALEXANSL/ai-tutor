"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { saveTrainerAction } from "@/app/actions/trainer";
import type { TrainerAnswer, TrainerProgress } from "@/lib/times-trainer";

interface Batch { id: string; answers: TrainerAnswer[]; finished: boolean }

/** Answers wait on the device until the server confirms them, so a lost connection or a closed page loses nothing. */
export function useTrainerSync(childId: string, onSaved: (progress: TrainerProgress) => void) {
  const key = `trainer-times:${childId}`;
  const [waiting, setWaiting] = useState(false);
  const busy = useRef(false);
  const saved = useRef(onSaved);
  useEffect(() => { saved.current = onSaved; });
  const memory = useRef<Batch[]>([]);
  const read = useCallback((): Batch[] => {
    try { return JSON.parse(localStorage.getItem(key) ?? "[]") as Batch[]; } catch { return memory.current; }
  }, [key]);
  const write = useCallback((batches: Batch[]) => {
    memory.current = batches;
    try { if (batches.length) localStorage.setItem(key, JSON.stringify(batches)); else localStorage.removeItem(key); } catch { /* private mode: memory only */ }
  }, [key]);

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      for (let batches = read().slice(0, 20); batches.length; batches = read().slice(0, 20)) {
        const result = await saveTrainerAction(batches);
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
  }, [read, write]);

  useEffect(() => {
    const retry = () => void flush();
    retry();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [flush]);

  const send = useCallback((answers: TrainerAnswer[], finished: boolean) => {
    if (!answers.length && !finished) return;
    write([...read(), { id: crypto.randomUUID(), answers, finished }]);
    void flush();
  }, [flush, read, write]);

  return { send, waiting };
}
