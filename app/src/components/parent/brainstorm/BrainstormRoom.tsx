"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  continueBrainstormAction, deleteBrainstormAction, planDevelopmentAction, finishBrainstormAction, pauseBrainstormAction, runBrainstormRoundAction,
  type BrainstormResult,
} from "@/app/actions/brainstorm";
import { parentButton, parentInput } from "@/app/parent/ui";
import { AGENTS, AGENT_LABEL, DEV_OWNERS, MAX_ROUNDS_PER_CYCLE, PLAN_ANSWER_LABEL, planAnswer, devPlanMarkdown, devPlanPath, exportPath, turnErrorReason, money, sessionMarkdown, type BrainstormMessage, type BrainstormSession, type Speaker } from "@/lib/brainstorm";
import { CatalogHeader } from "./CatalogHeader";
import { CrossReview, MaterialsPanel, TaskPackage } from "./RoomMaterials";

const COLOR: Record<Speaker, string> = {
  claude: "border-l-[#d97757]",
  gpt: "border-l-[#10a37f]",
  gemini: "border-l-[#4285f4]",
  alex: "border-l-p-primary",
};
const secondary = "inline-flex min-h-11 items-center justify-center rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";

/** D-152: the live discussion. While the session runs, the page asks the server for one round at a time. */
export function BrainstormRoom({ initial }: { initial: BrainstormSession }) {
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState<"round" | "finish" | "continue" | "pause" | "plan" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [rounds, setRounds] = useState(initial.roundsPerCycle);
  const inFlight = useRef(false);
  const [tick, setTick] = useState(0);

  const apply = (r: BrainstormResult) => {
    if (r.status === "ok") { setS(r.session); setError(null); return r.session; }
    setError(r.message);
    return null;
  };

  useEffect(() => {
    if (s.state !== "running" || inFlight.current || error) return;
    let cancelled = false;
    const otherTab = s.busyUntil && Date.parse(s.busyUntil) > Date.now();
    const timer = setTimeout(async () => {
      inFlight.current = true;
      setBusy("round");
      try {
        const next = apply(await runBrainstormRoundAction(s.id));
        // Another tab holds this round: wait and look again instead of spinning.
        if (next && next.round === s.round && next.state === "running" && !cancelled) await new Promise(r => setTimeout(r, 8000));
      } catch {
        setError("Зв’язок із сервером перервався. Натисніть «Спробувати ще раз».");
      } finally {
        inFlight.current = false;
        setBusy(null);
        if (!cancelled) setTick(t => t + 1);
      }
    }, otherTab ? 8000 : 50);
    return () => { cancelled = true; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.state, s.round, s.updatedAt, error, tick]);

  const byRound = new Map<number, BrainstormMessage[]>();
  for (const m of s.messages) {
    const key = m.speaker === "alex" ? m.round + 0.5 : m.round;
    byRound.set(key, [...(byRound.get(key) ?? []), m]);
  }
  const running = s.state === "running";
  const canFinish = !running && !s.summary && s.messages.some(m => m.speaker !== "alex" && !m.error);

  return (
    <div className="space-y-4">
      <CatalogHeader s={s} onSaved={setS} />

      {s.summary ? (
        <section className="rounded-2xl border-2 border-p-success bg-p-surface px-5 py-4.5" aria-label="Підсумок">
          <h2 className="mb-2 text-[16px] font-bold">{s.state === "consensus" ? "Згоди досягнуто: підсумок" : "Підсумок обговорення"}</h2>
          <p className="mb-3 whitespace-pre-wrap text-[14px]"><Rich text={s.summary.verdict} /></p>
          <SummaryList title="З чим погодились усі" items={s.summary.agreed} />
          <SummaryList title="Де лишились розбіжності" items={s.summary.disagreements} />
          <SummaryList title="Наступні кроки" items={s.summary.nextSteps} ordered />
          <p className="mt-2 text-[11px] text-p-muted">Підсумок: {s.summary.model} · {money(s.summary.costUsd)}</p>
          {s.private ? null : <Link href={`/parent/brainstorm?from=${s.id}#new`} className={`${secondary} mt-3`}>＋ Нове обговорення на основі цього</Link>}
        </section>
      ) : null}

      <MaterialsPanel s={s} onSaved={setS} />

      {[...byRound.entries()].sort((a, b) => a[0] - b[0]).map(([key, list]) => (
        <section key={key} aria-label={Number.isInteger(key) ? `Раунд ${key}` : "Коментар Алекса"}>
          {Number.isInteger(key) ? <h2 className="mb-2 text-[14px] font-bold text-p-muted">Раунд {key}</h2> : null}
          <div className={Number.isInteger(key) ? "grid gap-3 min-[1100px]:grid-cols-3" : ""}>
            {list.map((m, i) => <MessageCard key={`${key}-${m.speaker}-${i}`} m={m} />)}
          </div>
        </section>
      ))}

      {busy === "round" ? (
        <p role="status" className="animate-pulse rounded-xl bg-p-surface px-4 py-3 text-[14px] font-semibold">
          Раунд {s.round + 1}: {AGENTS.map(a => AGENT_LABEL[a]).join(", ")} думають… (зазвичай 30–90 секунд)
        </p>
      ) : null}
      {s.note ? <p role="status" className="rounded-xl bg-p-warn/15 px-4 py-3 text-[14px]">{s.note}</p> : null}
      {error ? (
        <div role="alert" className="rounded-xl bg-p-danger/15 px-4 py-3 text-[14px]">
          {error}{" "}
          <button type="button" className="font-bold underline" onClick={() => setError(null)}>Спробувати ще раз</button>
        </div>
      ) : null}

      {running ? (
        <button type="button" className={secondary} disabled={busy === "pause"} onClick={async () => { setBusy("pause"); apply(await pauseBrainstormAction(s.id)); setBusy(b => (b === "pause" ? null : b)); }}>
          Пауза після цього раунду
        </button>
      ) : (
        <section className="rounded-2xl border border-p-line bg-p-surface px-5 py-4.5">
          <h2 className="mb-2 text-[15px] font-semibold">{s.summary ? "Продовжити обговорення?" : "Ваш коментар"}</h2>
          <textarea
            value={comment}
            onChange={e => setComment(e.target.value)}
            rows={3}
            maxLength={8000}
            placeholder="Що врахувати, з чим ви не згодні, що уточнити (можна залишити порожнім)"
            className={`${parentInput} block min-h-24 py-2`}
            aria-label="Коментар для ШІ"
          />
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-[13px] font-bold">
              Ще раундів
              <input type="number" min={1} max={MAX_ROUNDS_PER_CYCLE} value={rounds} onChange={e => setRounds(Number(e.target.value))} className={`${parentInput} mt-1 block w-24`} />
            </label>
            <button type="button" className={parentButton} disabled={busy !== null} onClick={async () => {
              setBusy("continue");
              if (apply(await continueBrainstormAction(s.id, comment, rounds))) setComment("");
              setBusy(null);
            }}>{busy === "continue" ? "Зачекайте…" : "Продовжити"}</button>
            {canFinish ? (
              <button type="button" className={secondary} disabled={busy !== null} onClick={async () => { setBusy("finish"); apply(await finishBrainstormAction(s.id)); setBusy(null); }}>
                {busy === "finish" ? "Пишу підсумок…" : "Завершити й підсумувати"}
              </button>
            ) : null}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-p-line bg-p-surface px-5 py-4.5" aria-label="Для Claude і Codex">
        <h2 className="mb-1.5 text-[15px] font-semibold">Для Claude і Codex</h2>
        <p className="text-[13px] text-p-muted">
          Обговорення й матеріали зберігаються лише тут, у вашому закритому кабінеті (не в GitHub). Щоб передати його Claude чи Codex, скопіюйте й вставте в чат або завантажте файл і додайте до повідомлення.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <CopyButton text={() => sessionMarkdown(s)} label="Скопіювати запис" />
          <button type="button" className={secondary} onClick={() => download(sessionMarkdown(s), exportPath(s))}>Завантажити запис (.md)</button>
          {s.devPlan ? <CopyButton text={() => devPlanMarkdown(s, s.devPlan!)} label="Скопіювати план" /> : null}
          {s.devPlan ? <button type="button" className={secondary} onClick={() => download(devPlanMarkdown(s, s.devPlan!), devPlanPath(s))}>Завантажити план (.md)</button> : null}
        </div>

        <h3 className="mt-4 mb-1 text-[14px] font-semibold">Почати розробку</h3>
        {!s.summary ? (
          <p className="text-[13px] text-p-muted">Спершу «Завершити й підсумувати»: план розробки будується з підсумку.</p>
        ) : (
          <>
            <p className="text-[13px] text-p-muted">Claude розбиває домовленості на задачі й ділить їх між Claude Code і Codex так, щоб вони не заважали одне одному; Gemini перевіряє архітектуру й метод, GPT (модель Codex) враховує це й погоджує поділ. Орієнтовно $0,15–0,40.</p>
            <button type="button" className={`${s.devPlan ? secondary : parentButton} mt-2`} disabled={busy !== null || running} onClick={async () => { setBusy("plan"); apply(await planDevelopmentAction(s.id)); setBusy(null); }}>
              {busy === "plan" ? "Claude і Codex ділять задачі… (1–3 хв)" : s.devPlan ? "Скласти план заново" : "Почати розробку"}
            </button>
          </>
        )}
        {s.devPlan ? <DevPlanView s={s} /> : null}
        {s.devPlan ? <TaskPackage s={s} onSaved={setS} /> : null}
        {s.devPlan ? <CrossReview s={s} onSaved={setS} /> : null}
      </section>

      <form action={deleteBrainstormAction.bind(null, s.id)}>
        <button type="submit" disabled={running} className="min-h-11 text-[13px] font-bold text-p-danger disabled:opacity-50">Видалити це обговорення</button>
      </form>
    </div>
  );
}

function MessageCard({ m }: { m: BrainstormMessage }) {
  return (
    <article className={`rounded-xl border border-p-line border-l-4 bg-p-surface px-4 py-3 ${COLOR[m.speaker]}`}>
      <header className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-bold">{m.speaker === "alex" ? "Ваш коментар" : AGENT_LABEL[m.speaker]}</span>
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

function SummaryList({ title, items, ordered }: { title: string; items: string[]; ordered?: boolean }) {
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
function Rich({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b> : part.replace(/(^|\s)\*(\S[^*]*\S|\S)\*/g, "$1$2"),
  )}</>;
}

function download(text: string, path: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = path.split("/").pop()!; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const OWNER_UK = { claude: "Claude Code", codex: "Codex" } as const;

/** D-167: who does what, plus the one line Alex gives each agent. */
function DevPlanView({ s }: { s: BrainstormSession }) {
  const plan = s.devPlan!;
  const answer = planAnswer(s);
  return (
    <div className="mt-3 space-y-3" aria-label="План розробки">
      <div className="text-[14px]">
        <p><b>Ваша відповідь:</b> {answer?.by === "jarvis" ? "не потрібна, Джарвіс почав сам" : answer ? PLAN_ANSWER_LABEL[answer.status] : "ще немає"}</p>
        {answer?.remark ? <p className="whitespace-pre-wrap wrap-anywhere">Зауваження: {answer.remark}</p> : null}
        <Link href={`/parent/brainstorm/${s.id}/memory`} className="inline-flex min-h-11 items-center font-bold text-p-primary">{answer ? "Змінити відповідь →" : "Погодити чи повернути план →"}</Link>
      </div>
      <p className="text-[14px]"><b>Мета:</b> <Rich text={plan.goal} /></p>
      {plan.needsAlex.length ? (
        <div className="rounded-xl bg-p-warn/15 px-3 py-2 text-[13px]">
          <b>Потрібно від вас до старту:</b>
          <ul className="list-disc pl-5">{plan.needsAlex.map((x, i) => <li key={i}><Rich text={x} /></li>)}</ul>
        </div>
      ) : null}
      <div className="grid gap-3 min-[900px]:grid-cols-2">
        {DEV_OWNERS.map(owner => (
          <div key={owner} className="rounded-xl border border-p-line px-3 py-2">
            <h4 className="mb-1 text-[14px] font-bold">{OWNER_UK[owner]}</h4>
            <ol className="space-y-1.5 text-[13px]">
              {plan.tasks.filter(t => t.owner === owner).map(t => (
                <li key={t.id}><b>{t.id}.</b> <Rich text={t.title} />{t.dependsOn.length ? <span className="text-p-muted"> (після {t.dependsOn.join(", ")})</span> : null}</li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      {plan.notes ? <p className="text-[13px]"><b>Як домовились:</b> <Rich text={plan.notes} /></p> : null}
      {plan.critique?.map(c => (
        <div key={c.by} className="rounded-xl border border-p-line px-3 py-2 text-[13px]">
          <p><b>{AGENT_LABEL[c.by]} перевірив архітектуру й метод:</b> {c.verdict === "approve" ? "схвалює" : "мав зауваження (ChatGPT врахував їх у плані)"}. <Rich text={c.summary} /></p>
          {c.findings.length ? <ul className="list-disc pl-5">{c.findings.map((f, i) => <li key={i}><Rich text={`${f.problem} → ${f.fix}`} /></li>)}</ul> : null}
        </div>
      ))}
      <div className="rounded-xl bg-p-bg px-3 py-2 text-[13px]">
        <p className="mb-1 font-bold">Щоб почати самому, не чекаючи агентів:</p>
        <p>1. Натисніть «Скопіювати план».</p>
        <p>2. Claude Code і Codex напишіть: «Виконай свої задачі з цього плану» і вставте план.</p>
        <div className="mt-2"><CopyButton text={() => devPlanMarkdown(s, plan)} label="Скопіювати план" /></div>
      </div>
      <p className="text-[11px] text-p-muted">План: {plan.drafter} → перевірив {plan.reviewer} · {money(plan.costUsd)}</p>
    </div>
  );
}

/** D-169: hand a record or plan to Claude/Codex without storing it anywhere public. */
function CopyButton({ text, label }: { text: () => string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={secondary} onClick={async () => {
      try { await navigator.clipboard.writeText(text()); setDone(true); setTimeout(() => setDone(false), 2500); } catch { setDone(false); }
    }}>{done ? "Скопійовано ✓" : label}</button>
  );
}
