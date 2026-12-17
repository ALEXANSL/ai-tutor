"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** D-211: re-reads the page every 15 s while it is visible (the Short is being made or uploaded). */
export function RefreshWhileBusy() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 15000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
