"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ukrainian } from "@/components/homework/ListenButton";
import type { Subject } from "@/lib/jarvis-task";
import { AskJarvis } from "./AskJarvis";
import { JarvisAvatar } from "./JarvisFace";
import { useJarvisName } from "./Name";

function ConversationDialog({ close, subjects, voiceButton, recovery }: { recovery: React.MutableRefObject<string>; voiceButton: React.RefObject<HTMLButtonElement | null>; close: () => void; subjects: readonly Subject[] }) {
  const name = useJarvisName();
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} onCancel={close} aria-label={name}
      className="m-auto max-h-[90dvh] w-[min(92vw,25rem)] overflow-y-auto rounded-3xl bg-p-surface p-4 text-p-text shadow-xl backdrop:bg-black/55">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 text-lg font-bold [overflow-wrap:anywhere]">{name}</h2>
        <button type="button" className="min-h-11 px-3 font-bold" onClick={close}>Закрити</button>
      </div>

      <AskJarvis recovery={recovery} voiceButton={voiceButton} subjects={subjects} close={close} />
    </dialog>
  );
}

export function AssistantControls({ children, subjects = [] }: { children?: React.ReactNode; subjects?: readonly Subject[] }) {
  const voiceButton = useRef<HTMLButtonElement>(null);
  const recovery = useRef("");
  const [open, setOpen] = useState(false);
  // Mobile Chrome loads its voices only after the first question, so ask before the first tap.
  useEffect(() => { ukrainian(); }, []);
  const name = useJarvisName();
  return (
    <>
      <button type="button" aria-label={`${name} · ${children == null ? "Поговорити голосом" : "Поговорити"}`} aria-haspopup="dialog"
        className="inline-flex min-h-11 flex-none items-center gap-2 rounded-full text-sm font-bold"
        onClick={() => {
          // Keep speech synthesis within the original mobile user gesture.
          // Custom launchers only open the dialog. Never start from an effect.
          if (children != null) { setOpen(true); return; }
          flushSync(() => setOpen(true));
          if (!recovery.current) voiceButton.current?.click();
        }}>
        {children ?? <><JarvisAvatar mood="idle" className="size-10" /><span>Поговорити<span className="block text-xs">голосом</span></span></>}
      </button>
      {open && <ConversationDialog recovery={recovery} voiceButton={voiceButton} subjects={subjects} close={() => setOpen(false)} />}
    </>
  );
}

