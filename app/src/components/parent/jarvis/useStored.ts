"use client";
import { useCallback, useSyncExternalStore } from "react";

const memory = new Map<string, string>();
const listeners = new Set<() => void>();
const read = (key: string, keep: boolean) => {
  if (!memory.has(key) && keep) { try { memory.set(key, window.localStorage.getItem(key) ?? ""); } catch { /* storage is off */ } }
  return memory.get(key) ?? "";
};

/** Text kept on this device between visits; with `keep` off it lives only until the page is closed. */
export function useStored(key: string, keep = true): [string, (next: string | ((now: string) => string)) => void] {
  const value = useSyncExternalStore(
    changed => { listeners.add(changed); return () => { listeners.delete(changed); }; },
    () => read(key, keep), () => "",
  );
  const set = useCallback((next: string | ((now: string) => string)) => {
    const text = typeof next === "function" ? next(read(key, keep)) : next;
    memory.set(key, text);
    if (keep) { try { if (text) window.localStorage.setItem(key, text); else window.localStorage.removeItem(key); } catch { /* storage is off */ } }
    listeners.forEach(l => l());
  }, [key, keep]);
  return [value, set];
}
