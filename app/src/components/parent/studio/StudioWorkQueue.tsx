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
      try { const result = await wakeStudioWorkspaceAction(); if (!alive) return; setNotice(result.active ? `Незалежно готуються проєкти: ${result.active}. Можна створювати наступні; поточні продовжують роботу.` : "Фонову чергу перевірено."); if (result.active) router.refresh(); }
      catch { if (alive) setNotice("Не вдалося оновити чергу. Збережені завдання не скасовано."); }
      if (alive) timer = setTimeout(poll, 60000);
    };
    void poll(); return () => { alive = false; clearTimeout(timer); };
  }, [router]);
  return <p role="status" className="mb-4 text-sm text-p-muted">{notice || "Перевіряємо фонові проєкти…"}</p>;
}
