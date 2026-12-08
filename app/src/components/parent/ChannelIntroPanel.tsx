"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { withBusySignal } from "@/lib/busy-signal";
import { getBrowserSupabaseStorageClient } from "@/lib/supabase-browser";
import { INTRO_MAX_BYTES } from "@/lib/deck-opening";
import { parentButton } from "@/app/parent/ui";

/**
 * D-176: the channel's brand intro (2–3 s, made in Pictory): uploaded once, it opens every new
 * lesson video on the channel and in the app. Lessons already on YouTube keep their video.
 */
export function ChannelIntroPanel({ intro }: { intro: { url: string | null; name?: string; when: string } | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy: boolean; message: string | null }>({ busy: false, message: null });

  const call = async (body: object) => {
    const res = await fetch("/api/parent/youtube/intro", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { error?: string; path?: string; token?: string };
    if (!res.ok) throw new Error(json.error === "too_large" ? "Файл завеликий: заставка на 2–6 секунд важить кілька мегабайт."
      : json.error === "unsupported_type" ? "Потрібне відео MP4, MOV або WEBM." : "Не вдалося зберегти заставку. Спробуй ще раз.");
    return json;
  };

  const upload = async (file: File) => {
    setState({ busy: true, message: "Завантажую заставку…" });
    try {
      await withBusySignal(async () => {
        if (file.size > INTRO_MAX_BYTES) throw new Error("Файл завеликий: заставка на 2–6 секунд важить кілька мегабайт.");
        const mimeType = file.type || "video/mp4";
        const init = await call({ action: "init", mimeType, size: file.size });
        const client = getBrowserSupabaseStorageClient();
        if (!client) throw new Error("Сховище недоступне.");
        const { error } = await client.storage.from("video_lessons").uploadToSignedUrl(init.path!, init.token!, file, { contentType: mimeType });
        if (error) throw new Error("Не вдалося завантажити файл. Спробуй ще раз.");
        await call({ action: "save", path: init.path, name: file.name });
      });
      setState({ busy: false, message: "Готово: заставка стоятиме на початку кожного нового відео." });
      router.refresh();
    } catch (e) {
      setState({ busy: false, message: (e as Error).message });
    } finally {
      if (input.current) input.current.value = "";
    }
  };

  const remove = async () => {
    setState({ busy: true, message: null });
    try {
      await call({ action: "remove" });
      setState({ busy: false, message: "Заставку прибрано: нові відео починатимуться одразу з уроку." });
      router.refresh();
    } catch (e) {
      setState({ busy: false, message: (e as Error).message });
    }
  };

  return <div className="flex flex-col gap-3">
    <p className="text-sm text-p-muted">Коротке яскраве відео каналу на 2–3 секунди (наприклад, з Pictory). Завантаж його один раз — воно стоятиме на початку кожного нового уроку. Довше 6 секунд обріжеться.</p>
    {intro && <div className="flex flex-wrap items-start gap-4">
      {intro.url && <video src={intro.url} controls muted playsInline className="w-64 rounded-xl border border-p-line" />}
      <p className="text-sm">Зараз: <b>{intro.name ?? "заставка"}</b>, з {intro.when}.</p>
    </div>}
    <div className="flex flex-wrap gap-2">
      <label className={`${parentButton} cursor-pointer ${state.busy ? "pointer-events-none opacity-60" : ""}`}>
        {intro ? "Замінити заставку" : "Завантажити заставку"}
        <input ref={input} type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" disabled={state.busy}
          onChange={e => { const file = e.target.files?.[0]; if (file) void upload(file); }} />
      </label>
      {intro && <button type="button" onClick={() => void remove()} disabled={state.busy} className="rounded-xl px-4 py-2 text-sm font-bold text-p-danger">Прибрати</button>}
    </div>
    {state.message && <p role="status" className="text-sm">{state.message}</p>}
  </div>;
}
