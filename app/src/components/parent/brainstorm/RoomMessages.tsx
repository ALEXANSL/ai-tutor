import { AGENT_LABEL, turnErrorReason, money, type BrainstormMessage, type Speaker } from "@/lib/brainstorm";

export const COLOR: Record<Speaker, string> = {
  claude: "border-l-[#d97757]", gpt: "border-l-[#10a37f]", gemini: "border-l-[#4285f4]", alex: "border-l-p-primary",
};

export function MessageCard({ m }: { m: BrainstormMessage }) {
  return (
    <article className={`rounded-xl border border-p-line border-l-4 bg-p-surface px-4 py-3 ${COLOR[m.speaker]}`}>
      <header className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-bold">{m.speaker === "alex" ? "Ти" : AGENT_LABEL[m.speaker]}</span>
        {m.agree ? <span className="rounded-full bg-p-success/15 px-2 py-0.5 text-[11px] font-bold text-p-success">Згоден</span> : null}
      </header>
      {m.error ? (
        <p className="text-[13px] text-p-muted">Не відповів у цьому раунді: {turnErrorReason(m.error)}. Обговорення йде далі без нього.</p>
      ) : (
        <>
          <p className="whitespace-pre-wrap text-[14px] leading-relaxed"><Rich text={m.text} /></p>
          {m.replies?.length ? (
            <ul className="mt-2 space-y-1 border-t border-p-line pt-2 text-[13px]" aria-label="Відповіді учасникам">
              {m.replies.map((r, i) => <li key={i}><b>{r.to}</b> · {r.stance}: <Rich text={r.point} /></li>)}
            </ul>
          ) : null}
          {m.position ? <p className="mt-2 text-[13px]"><b>Позиція:</b> {m.position}</p> : null}
          {m.agree && m.consensus ? <p className="mt-1 text-[13px]"><b>Спільне рішення:</b> {m.consensus}</p> : null}
        </>
      )}
      {m.model ? <p className="mt-2 text-[11px] text-p-muted">{m.model} · {money(m.costUsd ?? 0)}</p> : null}
    </article>
  );
}

export function SummaryList({ title, items, ordered }: { title: string; items: string[]; ordered?: boolean }) {
  if (!items.length) return null;
  const List = ordered ? "ol" : "ul";
  return (
    <div className="mb-2">
      <h3 className="text-[13px] font-bold">{title}</h3>
      <List className={`${ordered ? "list-decimal" : "list-disc"} pl-5 text-[14px]`}>{items.map((x, i) => <li key={i}><Rich text={x} /></li>)}</List>
    </div>
  );
}

/** Models write a little Markdown: **bold** shows as bold, single *stars* are dropped. */
export function Rich({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b> : part.replace(/(^|\s)\*(\S[^*]*\S|\S)\*/g, "$1$2"),
  )}</>;
}
