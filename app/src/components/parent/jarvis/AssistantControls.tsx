"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { Subject } from "@/lib/jarvis-task";
import { AskJarvis } from "./AskJarvis";
import { JarvisAvatar } from "./JarvisFace";
import { useJarvisName } from "./Name";

function ConversationDialog({ close, subjects }: { close: () => void; subjects: readonly Subject[] }) {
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

      <AskJarvis subjects={subjects} close={close} />
    </dialog>
  );
}

export function AssistantControls({ children, subjects = [] }: { children?: React.ReactNode; subjects?: readonly Subject[] }) {
  const [open, setOpen] = useState(false);
  const name = useJarvisName();
  return (
    <>
      <button type="button" aria-label={`${name} · Поговорити`} aria-haspopup="dialog"
        className="inline-flex min-h-11 flex-none items-center gap-2 rounded-full text-sm font-bold"
        onClick={() => setOpen(true)}>
        {children ?? <><JarvisAvatar mood="idle" className="size-10" />Поговорити</>}
      </button>
      {open && <ConversationDialog subjects={subjects} close={() => setOpen(false)} />}
    </>
  );
}

