"use client";
import Link from "next/link";
import { useActionState, useState, startTransition } from "react";
import { createBrainstormAction, type CreateState } from "@/app/actions/brainstorm";
import { Panel } from "@/app/parent/ui";
import { DEFAULT_ROUNDS } from "@/lib/brainstorm";
import { Composer, joined } from "./Composer";
import { useDictation } from "./useVoice";

const idle: CreateState = { status: "idle" };

/** The first thing on the parent's home: one field that opens a conversation. */
export function AskJarvis() {
  const [state, create, pending] = useActionState(createBrainstormAction, idle);
  const [text, setText] = useState("");
  const voice = useDictation(said => setText(t => joined(t, said)));
  const send = () => {
    const form = new FormData();
    form.set("question", text);
    form.set("library", "on");
    startTransition(() => create(form));
  };
  return (
    <Panel title="Напиши Джарвісу">
      <Composer text={text} onText={setText} onSend={send} sending={pending} placeholder="Ідея, питання чи завдання" voice={voice} />
      {pending && <p role="status" className="mt-2 text-[13px] font-semibold">Відкриваю розмову…</p>}
      {state.status === "error" && state.message && <p role="alert" className="mt-2 text-[13px] font-bold text-p-danger">{state.message}</p>}
      <p className="mt-2 text-[13px] text-p-muted">
        Обговорять Claude, ChatGPT і Gemini: до {DEFAULT_ROUNDS} раундів, приблизно $0,10–0,25 за кожен.{" "}
        <Link href="/parent/brainstorm?new=1#new" className="inline-flex min-h-11 items-center font-bold text-p-primary">З файлами або приватно →</Link>
      </p>
    </Panel>
  );
}
