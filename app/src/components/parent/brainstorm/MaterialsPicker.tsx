"use client";

import { useRef, useState } from "react";
import { searchBrainstormLibraryAction } from "@/app/actions/brainstorm";
import { parentInput } from "@/app/parent/ui";
import { getBrowserSupabaseStorageClient } from "@/lib/supabase-browser";
import { ATTACH_ACCEPT, ATTACH_LABEL, MAX_ATTACH_BYTES, attachFormat, type LibraryEntry, type MaterialRequest } from "@/lib/brainstorm-materials";

const KIND_ICON: Record<string, string> = { lesson: "📘", presentation: "🖼️", video: "🎬", audio: "🎧", book: "📚" };
const secondary = "inline-flex min-h-11 items-center justify-center rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";

/** Sends one file straight to private storage; returns what the server should read. */
async function stage(file: File): Promise<MaterialRequest> {
  if (!attachFormat(file.name)) throw new Error(`${file.name}: такий формат ШІ не прочитає`);
  if (file.size > MAX_ATTACH_BYTES) throw new Error(`${file.name}: завеликий (до 50 МБ)`);
  const init = await fetch("/api/parent/brainstorm/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileName: file.name, size: file.size }) });
  if (!init.ok) throw new Error(`${file.name}: не вдалося підготувати завантаження`);
  const { path, token } = await init.json() as { path: string; token: string };
  const client = getBrowserSupabaseStorageClient();
  if (!client) throw new Error("Завантаження тимчасово недоступне.");
  const { error } = await client.storage.from("course_import_staging").uploadToSignedUrl(path, token, file);
  if (error) throw new Error(`${file.name}: не передався, перевірте з'єднання`);
  return { kind: "file", path, name: file.name };
}

/**
 * D-177: «Додати файл» and «Додати з бібліотеки». Files go to private storage first; `onAdd` gets
 * the list (the create form keeps it until «Почати», the session page reads it at once).
 */
export function MaterialsPicker({ onAdd, disabled }: { onAdd: (m: MaterialRequest[]) => Promise<string | void> | string | void; disabled?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<LibraryEntry[] | null>(null);

  const add = async (list: MaterialRequest[]) => {
    const msg = await onAdd(list);
    if (msg) setProblem(msg);
  };

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setProblem(null);
    const staged: MaterialRequest[] = [];
    const errors: string[] = [];
    let n = 0;
    for (const f of Array.from(files)) {
      setBusy(`Завантажую ${++n} з ${files.length}: ${f.name}…`);
      try { staged.push(await stage(f)); } catch (e) { errors.push(e instanceof Error ? e.message : f.name); }
    }
    if (staged.length) { setBusy("ШІ читає файли… (фото й скани — до хвилини)"); await add(staged); }
    if (errors.length) setProblem(errors.join("; "));
    setBusy(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const search = async () => {
    setBusy("Шукаю в бібліотеці…");
    const r = await searchBrainstormLibraryAction(q);
    setBusy(null);
    if (r.status === "ok") setFound(r.items); else setProblem(r.message);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary} disabled={disabled || !!busy} onClick={() => fileRef.current?.click()}>📎 Додати файли</button>
        <button type="button" className={secondary} disabled={disabled || !!busy} onClick={() => setOpen(o => !o)} aria-expanded={open}>📚 Додати з бібліотеки</button>
        <input ref={fileRef} type="file" multiple accept={ATTACH_ACCEPT} className="hidden" onChange={e => pick(e.target.files)} aria-label="Файли для обговорення" />
      </div>
      <p className="text-[12px] text-p-muted">{ATTACH_LABEL}; до 50 МБ кожен. ШІ читають текст, таблиці й зображення.</p>
      {open ? (
        <div className="rounded-xl border border-p-line px-3 py-2">
          <div className="flex flex-wrap gap-2">
            <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (q.trim()) search(); } }} placeholder="Назва уроку, предмет або тема" className={`${parentInput} min-w-0 flex-1`} aria-label="Пошук у бібліотеці" />
            <button type="button" className={secondary} disabled={!q.trim() || !!busy} onClick={search}>Знайти</button>
          </div>
          {found ? (
            found.length ? (
              <ul className="mt-2 space-y-1">
                {found.map(item => (
                  <li key={item.key} className="flex items-center justify-between gap-2 text-[14px]">
                    <span>{KIND_ICON[item.kind] ?? "•"} {item.title}{item.subject ? <span className="text-p-muted"> · {item.subject}</span> : null}</span>
                    <button type="button" className="min-h-11 shrink-0 px-2 font-bold text-p-primary disabled:opacity-60" disabled={!!busy} onClick={async () => {
                      setBusy(`Додаю «${item.title}»…`);
                      await add([{ kind: "library", key: item.key, title: item.title }]);
                      setFound(list => list?.filter(x => x.key !== item.key) ?? null);
                      setBusy(null);
                    }}>＋ Додати</button>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-[13px] text-p-muted">Нічого не знайдено. Спробуйте інше слово.</p>
          ) : null}
        </div>
      ) : null}
      {busy ? <p role="status" className="animate-pulse text-[13px] font-semibold">{busy}</p> : null}
      {problem ? <p role="alert" className="text-[13px] font-bold text-p-danger">{problem}</p> : null}
    </div>
  );
}
