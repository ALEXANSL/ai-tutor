"use client";

import { useActionState } from "react";
import { saveLearningRulesAction } from "@/app/actions/learning-rules";
import { idleState } from "@/app/actions/state";
import { FormMessage } from "@/components/FormMessage";
import { RULE_NAMES, RULES, type LearningRules, type RuleSet } from "@/lib/lesson-hub/rules";

const select = "min-h-11 w-full rounded-xl border border-p-line bg-p-bg px-3 text-[15px] text-p-text outline-none focus:border-p-primary sm:w-52";
const answer = (value: boolean | undefined) => value === undefined ? "" : value ? "yes" : "no";
const word = (value: boolean | undefined) => value ? "Обов’язково" : "За бажанням";

function Fields({ scope, own, general }: { scope: string; own: RuleSet; general?: RuleSet }) {
  return <div className="divide-y divide-p-line">{RULE_NAMES.map(rule => (
    <label key={rule} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="min-w-0"><span className="block text-[15px] font-bold">{RULES[rule].title}</span><span className="block text-[13px] text-p-muted">{RULES[rule].about}</span></span>
      <select name={`${scope}:${rule}`} defaultValue={general ? answer(own[rule]) : answer(own[rule] ?? false)} className={select}>
        {general && <option value="">Як для всіх: {word(general[rule]).toLowerCase()}</option>}
        <option value="no">{word(false)}</option>
        <option value="yes">{word(true)}</option>
      </select>
    </label>))}</div>;
}

/** Child Hub T21: what must come before «Підготувати роботу», for all subjects and for each one. */
export function LearningRulesForm({ rules, subjects }: { rules: LearningRules; subjects: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(saveLearningRulesAction, idleState);
  // React resets a form after its action; the new key shows what has really been saved.
  return <form key={JSON.stringify(rules)} action={action} className="space-y-4">
    <div><h3 className="text-[15px] font-bold">Усі предмети</h3><Fields scope="all" own={rules.all} /></div>
    <div className="space-y-2"><h3 className="text-[15px] font-bold">Окремі предмети</h3>
      {subjects.map(subject => {
        const own = rules.subjects[subject.id] ?? {}, count = Object.keys(own).length;
        return <details key={subject.id} className="rounded-xl border border-p-line px-4">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[15px] font-bold"><span className="min-w-0 break-words">{subject.name}</span><span className="shrink-0 text-[13px] font-normal text-p-muted">{count ? `Своїх правил: ${count}` : "Як для всіх"}</span></summary>
          <Fields scope={subject.id} own={own} general={rules.all} />
        </details>;
      })}</div>
    <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-p-primary px-4 text-[14px] font-bold text-white disabled:opacity-60">{pending ? "Зберігаємо…" : "Зберегти правила"}</button>
    <FormMessage state={state} />
  </form>;
}
