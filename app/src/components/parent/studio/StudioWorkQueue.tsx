"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { wakeStudioWorkspaceAction } from "@/app/actions/studio-activity";
export function StudioWorkQueue() {
  const router = useRouter(); const [notice, setNotice] = useState("");
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout>;
    // Speed (2026-12-08): every 20 s this re-rendered the whole studio page even with nothing running.
    const poll = async () => {
      if (document.visibilityState !== "visible") { if (alive) timer = setTimeout(poll, 60000); return; }
      try { const result = await wakeStudioWorkspaceAction(); if (!alive) return; setNotice(""); if (result.active) router.refresh(); }
      catch { if (alive) setNotice("Не вдалося оновити чергу. Збережені завдання не скасовано."); }
      if (alive) timer = setTimeout(poll, 60000);
    };
    void poll(); return () => { alive = false; clearTimeout(timer); };
  }, [router]);
  // D-189: the overview shows what is being prepared; this line only speaks up when the check fails.
  return <p role="status" className={notice ? "mb-4 text-sm text-p-muted" : "sr-only"}>{notice}</p>;
}
