"use client";
import { ROUND_CHOICES } from "@/lib/brainstorm";

/** How many rounds the AIs may discuss before they stop and wait for the parent. */
export function RoundsPicker({ value, onChange, name = "rounds", legend = "Скільки раундів до зупинки" }: { value: number; onChange: (rounds: number) => void; name?: string; legend?: string }) {
  // A discussion started earlier may have another number: it stays visible until the parent changes it.
  const choices = [...new Set([...ROUND_CHOICES, value])].sort((a, b) => a - b);
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-bold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map(n => <label key={n} className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-p-line text-[15px] font-bold has-checked:border-p-primary has-checked:bg-p-primary has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-p-primary">
          <input type="radio" name={name} value={n} checked={n === value} onChange={() => onChange(n)} className="sr-only" />{n}
        </label>)}
      </div>
    </fieldset>
  );
}
