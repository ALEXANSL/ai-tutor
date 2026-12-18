"use client";

import { useEffect, useState } from "react";
import { courseVoiceAction, setCourseVoiceAction } from "@/app/actions/studio";
import { parentInput } from "@/app/parent/ui";

/** D-220: one narration voice for every module of the course (the family default stays for lessons). */
export function CourseVoicePicker({ id, disabled = false }: { id: string; disabled?: boolean }) {
  const [voices, setVoices] = useState<{ id: string; label: string }[]>([]);
  const [voiceId, setVoiceId] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    let live = true;
    void courseVoiceAction(id).then(result => {
      if (!live) return;
      if (result.status === "ok") { setVoices(result.voices); setVoiceId(result.voiceId); }
      else setStatus(result.message);
    });
    return () => { live = false; };
  }, [id]);
  async function choose(next: string) {
    setVoiceId(next); setStatus("Зберігаю…");
    const result = await setCourseVoiceAction(id, next);
    setStatus(result.status === "ok" ? "Голос курсу збережено: ним озвучимо всі модулі, які ще не озвучено." : result.message);
  }
  if (!voices.length) return status ? <p className="text-sm text-p-muted">{status}</p> : null;
  return <section className="rounded-2xl border border-p-line bg-p-surface p-4 text-sm" aria-label="Голос курсу">
    <label className="block font-bold">Голос курсу
      <select value={voiceId} disabled={disabled} onChange={event => void choose(event.target.value)} className={`${parentInput} mt-2 font-normal`}>
        {!voices.some(v => v.id === voiceId) && <option value="">Голос за замовчуванням</option>}
        {voices.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
    </label>
    <p className="mt-2 text-p-muted" role="status">{status || "Озвучує всі модулі цього курсу. Голос для дитячих уроків не змінюється."}</p>
  </section>;
}
