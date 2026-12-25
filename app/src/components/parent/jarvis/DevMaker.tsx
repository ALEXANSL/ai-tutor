"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { orderDevAction } from "@/app/actions/jarvis-dev";
import { parentButton } from "@/app/parent/ui";
import { DEV_AGENTS, DEV_AGENT_NAME, devStatus, type DevAgent, type DevOrder } from "@/lib/jarvis-dev";

const none: Record<DevAgent, boolean> = { claude: false, gemini: false, codex: false };

/** An order for a coding AI, from the parent's own words. */
export function DevMaker({ text, coders = none, onSent }: { text: string; coders?: Record<DevAgent, boolean>; onSent: () => void }) {
  const [agent, setAgent] = useState<DevAgent>(DEV_AGENTS.find(a => coders[a]) ?? "claude");
  const [id, setId] = useState<{ key: string; id: string } | null>(null);
  const [made, setMade] = useState<DevOrder | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const ready = text.trim().length >= 5;
  const go = () => start(async () => {
    setError("");
    const key = `${agent}\n${text.trim()}`, use = id?.key === key ? id : { key, id: crypto.randomUUID() };
    setId(use);
    const r = await orderDevAction({ id: use.id, agent, text: text.trim() }).catch(() => ({ status: "error" as const, message: "Зв’язок перервався. Перевір список завдань, перш ніж надсилати ще раз." }));
    if (r.status === "error") { setError(r.message); return; }
    setMade(r.order ?? null); setId(null); onSent();
  });
  const url = made?.runs.at(-1)?.url;
  if (made) return (
    <section aria-label="Завдання на розробку" className="space-y-3">
      <div role="status"><p className="text-[17px] font-bold wrap-anywhere">{made.title}</p><p className="text-[14px] text-p-muted">{devStatus(made, made.state).text}</p></div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href={`/parent/jarvis/dev#order-${made.id}`} className={parentButton}>{made.state === "new" ? "Взяти текст завдання" : "Стежити за завданням"}</Link>
        {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[14px] font-bold text-p-primary">Відкрити роботу ↗</a>}
        <button type="button" className="min-h-11 text-[14px] font-bold text-p-primary" onClick={() => setMade(null)}>Ще одне завдання</button>
      </div>
    </section>
  );
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Хто виконує" className="flex flex-wrap gap-2">
        {DEV_AGENTS.map(a => <button key={a} type="button" aria-pressed={a === agent} disabled={pending} onClick={() => setAgent(a)}
          className={`min-h-11 rounded-xl border px-4 text-[14px] font-bold ${a === agent ? "border-p-primary bg-p-primary text-white" : "border-p-line"}`}>{DEV_AGENT_NAME[a]}</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" disabled={!ready || pending} onClick={go} className={`${parentButton} min-h-12`}>{pending ? "Передаю…" : coders[agent] ? "Передати в роботу" : "Створити завдання"}</button>
        <p className="min-w-0 flex-1 basis-52 text-[13px] text-p-muted">{!ready ? "Спершу опиши вище, що зробити в застосунку."
          : coders[agent] ? `У межах твоєї підписки, без оплати API. ${agent === "claude" ? "Claude сам випустить готове на сайт, стан побачиш у «Розробці»." : "Готове покажу в «Розробці», випустиш однією кнопкою."}`
            : agent === "codex" ? "Codex не приймає завдань із застосунку: текст скопіюєш йому сам, а результат я знайду на GitHub."
              : "Ще не підключено: поки що текст скопіюєш сам. "}{ready && !coders[agent] && agent !== "codex" && <Link href="/parent/jarvis/dev#connect" className="font-bold text-p-primary">Як підключити →</Link>}</p>
      </div>
      {error && <p role="alert" className="text-[14px] font-bold text-p-danger">{error}</p>}
    </div>
  );
}
