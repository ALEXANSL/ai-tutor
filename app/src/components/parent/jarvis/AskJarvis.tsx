"use client";
import Link from "next/link";
import { useActionState, useState, startTransition } from "react";
import { createBrainstormAction, type CreateState } from "@/app/actions/brainstorm";
import { Panel } from "@/app/parent/ui";
import { DEFAULT_ROUNDS, clampRounds, roundsLabel } from "@/lib/brainstorm";
import { FRAGMENT_LABEL } from "@/lib/brainstorm-search";
import { Composer, joined } from "./Composer";
import { JarvisAvatar } from "./JarvisFace";
import { RoundsPicker } from "./RoundsPicker";
import { useStored } from "./useStored";
import { useDictation } from "./useVoice";

const money = (usd: number) => `$${usd.toFixed(2).replace(".", ",")}`;
const idle: CreateState = { status: "idle" };

/** The first thing on the parent's home: one field that opens a conversation. */
export function AskJarvis() {
  const [state, create, pending] = useActionState(createBrainstormAction, idle);
  const [text, setText] = useState("");
  const [stored, setStored] = useStored("jarvis-rounds");
  const rounds = stored ? clampRounds(stored) : DEFAULT_ROUNDS;
  const voice = useDictation(said => setText(t => joined(t, said)));
  const send = (earlier?: string | null, discuss = false) => {
    const form = new FormData();
    form.set("question", text);
    form.set("rounds", String(rounds));
    form.set("library", "on");
    // `null`: the parent said it is a separate case. Not chosen yet: Jarvis looks for the earlier discussion himself.
    if (earlier) form.set("from", earlier); else if (earlier === undefined) form.set("recall", "on");
    // A question about what was decided is answered from memory first, until the parent asks to discuss it.
    if (earlier === undefined && !discuss) form.set("remember", "on");
    startTransition(() => create(form));
  };
  return (
    <Panel>
      <div className="mb-3.5 flex items-center gap-3">
        <JarvisAvatar mood={pending ? "thinking" : voice.listening ? "listening" : "idle"} className="size-16" />
        <h2 className="text-[17px] font-bold">Напиши Джарвісу</h2>
      </div>
      <Composer text={text} onText={setText} onSend={() => send()} sending={pending} placeholder="Ідея, питання чи завдання" voice={voice} />
      {pending && <p role="status" className="mt-2 text-[13px] font-semibold">Дивлюся, що ми вже обговорювали…</p>}
      {/* Found for these exact words: after an edit the earlier discussions are looked for again. */}
      {state.status === "choose" && !pending && state.question === text.trim() && <div role="group" aria-labelledby="ask-which" className="mt-3 space-y-2">
        <p id="ask-which" role="status" className="text-[15px] font-bold">Яку розмову продовжуємо?</p>
        {state.choices.map(c => <button key={c.id} type="button" onClick={() => send(c.id)} className="block w-full rounded-xl border border-p-line px-4 py-3 text-left">
          <b className="block text-[15px] wrap-anywhere">{c.title}</b>
          <span className="block text-[13px] text-p-muted wrap-anywhere">{new Date(c.at).toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}{c.gist && c.gist !== c.title ? ` · ${c.gist}` : ""}</span>
        </button>)}
        <button type="button" onClick={() => send(null)} className="min-h-11 w-full rounded-xl border border-p-line px-4 text-left text-[15px] font-bold">Це окрема справа</button>
      </div>}
      {state.status === "remembered" && !pending && state.question === text.trim() && <section aria-labelledby="remembered" className="mt-3 space-y-2">
        <p id="remembered" role="status" className="text-[15px] font-bold">{state.found.length ? "Ось що я пам’ятаю:" : "Не пам’ятаю такого."}</p>
        {state.found.map((f, i) => <Link key={i} href={`/parent/brainstorm/${f.id}`} className="block rounded-xl border border-p-line px-4 py-3">
          <span className="block text-[15px] wrap-anywhere">{f.text}</span>
          <span className="block text-[13px] text-p-muted wrap-anywhere">{f.kind === "talk" ? "Розмова" : FRAGMENT_LABEL[f.kind]} · {new Date(f.at).toLocaleDateString("uk-UA", { day: "numeric", month: "long" })} · {f.title}</span>
        </Link>)}
        <button type="button" onClick={() => send(undefined, true)} className="min-h-11 w-full rounded-xl border border-p-line px-4 text-left text-[15px] font-bold">Обговорити це з трьома ШІ</button>
      </section>}
      {state.status === "error" && state.message && <p role="alert" className="mt-2 text-[13px] font-bold text-p-danger">{state.message}</p>}
      <div className="mt-3"><RoundsPicker value={rounds} onChange={n => setStored(String(n))} /></div>
      <p className="mt-2 text-[13px] text-p-muted">
        Claude, ChatGPT і Gemini обговорять це й зупиняться, щойно дійдуть згоди або мине {roundsLabel(rounds)}: приблизно до {money(rounds * 0.25)}. Сторінку можна закрити.{" "}
        <Link href="/parent/brainstorm?new=1#new" className="inline-flex min-h-11 items-center font-bold text-p-primary">З файлами або приватно →</Link>
      </p>
    </Panel>
  );
}
