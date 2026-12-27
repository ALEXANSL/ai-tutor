"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { applyTheme } from "@/components/ThemeToggle";
import { commands, findCommand } from "@/lib/jarvis-controls";
import { JarvisAvatar } from "./JarvisFace";
import { useJarvisName } from "./Name";
import { useDictation } from "./useVoice";

const button = "min-h-11 rounded-xl border border-p-line px-3 text-sm font-bold";
const primary = "flex min-h-12 items-center justify-center rounded-xl bg-p-primary px-4 font-bold text-white";

export function CommandPreview({ command, close }: { command: (typeof commands)[number]; close: () => void }) {
  function apply() {
    if ("href" in command) return;
    close();
    const action = command.action;
    if (action === "dark" || action === "light") applyTheme(action);
    else window.scrollTo({ top: action === "top" ? 0 : document.documentElement.scrollHeight });
  }

  return ("href" in command ? (
        <div className="grid gap-2">
          <Link href={command.href} prefetch={false} onClick={close} className={primary}>Відкрити тут · {command.label}</Link>
          <a href={command.href} target="_blank" rel="noopener noreferrer" onClick={close}
            className={button + " flex items-center justify-center"}>В іншій вкладці · зберегти поточну</a>
          <p className="text-xs text-p-muted">Є незбережені зміни? Вибери іншу вкладку.</p>
        </div>
      ) : <button type="button" className={primary + " w-full"} onClick={apply}>Застосувати · {command.label}</button>);
}

function Commands({ close }: { close: () => void }) {
  const name = useJarvisName();
  const [text, setText] = useState("");
  const voice = useDictation(setText);
  const command = findCommand(text, name);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} onCancel={close} aria-label="Керування застосунком"
      className="m-auto max-h-[90dvh] w-[min(92vw,25rem)] overflow-y-auto rounded-3xl bg-p-surface p-4 text-p-text shadow-xl backdrop:bg-black/55">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 text-lg font-bold [overflow-wrap:anywhere]">{name}</h2>
        <button type="button" className={button} onClick={close}>Закрити</button>
      </div>
      <JarvisAvatar greet mood={voice.listening ? "listening" : "idle"} className="mx-auto my-3 block size-36" />
      <label className="block text-sm font-bold">Що зробити?
        <input className="mt-2 block min-h-12 w-full rounded-xl border border-p-line bg-p-bg px-3 text-base font-normal"
          placeholder="Скажи або напиши «Відкрий YouTube»" value={text} maxLength={140}
          readOnly={voice.listening} onChange={e => setText(e.target.value)} />
      </label>
      {voice.available && <button type="button" className={button + " mt-2 w-full"} aria-pressed={voice.listening}
        onClick={() => { if (!voice.listening) setText(""); voice.toggle(); }}>
        {voice.listening ? "Зупинити мікрофон" : "Сказати команду"}
      </button>}
      <div className="my-3 text-sm" role="status">
        {voice.listening ? voice.heard || "Слухаю…" : (!text && voice.problem) || (text.trim() && !command ? "Такої команди немає. Вибери дію нижче." : "")}
      </div>
      {!voice.listening && command && <CommandPreview command={command} close={close} />}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {commands.map(item => <button type="button" key={item.label} className={button}
          disabled={voice.listening} onClick={() => setText(item.label)}>{item.label}</button>)}
      </div>
    </dialog>
  );
}

export function AssistantControls({ children }: { children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const name = useJarvisName();
  return (
    <>
      <button type="button" aria-label={`${name} · Керувати застосунком`} aria-haspopup="dialog"
        className="inline-flex min-h-11 flex-none items-center gap-2 rounded-full text-sm font-bold"
        onClick={() => setOpen(true)}>
        {children ?? <><JarvisAvatar mood="idle" className="size-10" />Команди</>}
      </button>
      {open && <Commands close={() => setOpen(false)} />}
    </>
  );
}
