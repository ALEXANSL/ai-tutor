"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** While the background work runs, the open page refreshes itself; closing it changes nothing on the server. */
export function AutoRefresh({ everyMs = 10_000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, everyMs);
    return () => window.clearInterval(timer);
  }, [router, everyMs]);
  return null;
}
