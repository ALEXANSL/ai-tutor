"use client";
import { useState } from "react";
import { AGENT_LABEL, DEV_OWNERS, devPlanMarkdown, money, type BrainstormSession } from "@/lib/brainstorm";
import { Rich } from "./RoomMessages";

export const secondary = "inline-flex min-h-11 items-center justify-center rounded-xl border border-p-line px-4 text-[14px] font-bold disabled:opacity-60";

export function download(text: string, path: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = path.split("/").pop()!; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const OWNER_UK = { claude: "Claude Code", codex: "Codex" } as const;

/** D-167: who does what, plus the one line Alex gives each agent. */
export function DevPlanView({ s }: { s: BrainstormSession }) {
  const plan = s.devPlan!;
  return (
    <div className="mt-3 space-y-3" aria-label="План розробки">
      <p className="text-[14px]"><b>Мета:</b> <Rich text={plan.goal} /></p>
      <div className="grid gap-3 ">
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
        <p className="mb-1 font-bold">Щоб почати:</p>
        <p>1. Натисни «Скопіювати план».</p>
        <p>2. Claude Code і Codex напиши: «Виконай свої задачі з цього плану» і встав план.</p>
        <div className="mt-2"><CopyButton text={() => devPlanMarkdown(s, plan)} label="Скопіювати план" /></div>
      </div>
      <p className="text-[11px] text-p-muted">План: {plan.drafter} → перевірив {plan.reviewer} · {money(plan.costUsd)}</p>
    </div>
  );
}

/** D-169: hand a record or plan to Claude/Codex without storing it anywhere public. */
export function CopyButton({ text, label }: { text: () => string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={secondary} onClick={async () => {
      try { await navigator.clipboard.writeText(text()); setDone(true); setTimeout(() => setDone(false), 2500); } catch { setDone(false); }
    }}>{done ? "Скопійовано ✓" : label}</button>
  );
}
