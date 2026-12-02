"use client";

import { useActionState, useState } from "react";
import { saveDefaultVoiceAction } from "@/app/actions/elevenlabs";
import { idleState } from "@/app/actions/state";
import { parentButton, parentInput } from "@/app/parent/ui";

import { voiceLabel, type ElevenLabsVoice } from "@/lib/elevenlabs-voice";

/** D-148: choose the default ElevenLabs voice for new narrated lessons, with a short preview. */
export function DefaultVoiceForm({ voices, current }: { voices: ElevenLabsVoice[]; current: string }) {
  const [state, action, pending] = useActionState(saveDefaultVoiceAction, idleState);
  const [picked, setPicked] = useState(current || voices[0]?.id || "");
  const preview = voices.find(v => v.id === picked)?.previewUrl;
  if (!voices.length) return <p className="text-sm text-p-muted">Список голосів ElevenLabs недоступний. Додайте голоси в розділ My Voices на сайті ElevenLabs.</p>;
  return <form action={action} className="space-y-2">
    <label className="block text-sm font-bold">Голос за замовчуванням для нових уроків
      <select name="voiceId" className={`${parentInput} mt-1 block w-full`} value={picked} onChange={e => setPicked(e.target.value)}>
        {voices.map(v => <option key={v.id} value={v.id}>{voiceLabel(v)}</option>)}
      </select>
    </label>
    {preview ? <audio key={preview} controls preload="none" src={preview} className="w-full" aria-label="Зразок голосу" /> : null}
    <p className="text-sm text-p-muted">Окремому уроку голос можна змінити на його сторінці кнопкою «Переозвучити». Нові голоси додаються на сайті ElevenLabs у My Voices і з’являються тут самі.</p>
    <button type="submit" disabled={pending} className={parentButton}>{pending ? "Зберігаю…" : "Зберегти голос"}</button>
    {state.status !== "idle" && state.message ? <p role={state.status === "error" ? "alert" : "status"} className="text-[13px] font-bold">{state.message}</p> : null}
  </form>;
}
