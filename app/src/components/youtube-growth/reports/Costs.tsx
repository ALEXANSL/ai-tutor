"use client";
import { useCallback, useEffect, useState } from "react";
import type { Cost, CostPart, Kind, Money, VideoCost } from "@/lib/youtube-growth/contracts";
import { dayName } from "@/lib/youtube-growth/view";
import { ask } from "../api";
import { Note, button, card } from "../ui";

const PART: Record<CostPart, string> = { text: "Сценарій і тексти", pictures: "Ілюстрації та схеми", voice: "Озвучка", checks: "Перевірка якості", publishing: "Опис для YouTube" };
const amount = ({ currency, amount: value }: Money): string => value > 0 && value < 0.01 ? `< ${amount({ currency, amount: 0.01 })}` : new Intl.NumberFormat("uk-UA", { style: "currency", currency, currencyDisplay: currency === "USD" ? "narrowSymbol" : "code" }).format(value);
export const money = (list: Money[]) => list.length ? list.map(amount).join(" + ") : "—";
const interval = (c: Cost) => !c.from ? "" : c.from === c.to ? dayName(c.from) : `${dayName(c.from)} – ${dayName(c.to!)}`;
export const calls = (n: number) => `Викликів без відомої ціни: ${n}. Вони не враховані, тому справжня сума більша.`;

/** Total, what it is made of, its days and whether it is all of it. Always together. */
export function CostTable({ cost }: { cost: Cost }) {
  if (!cost.from) return <p className="text-sm">Записів про витрати немає.</p>;
  return <div className="grid grid-cols-1 gap-2"><p className="text-[26px] leading-tight font-bold tabular-nums">{money(cost.total)}</p>
    <p className="text-sm">{cost.unknown ? <><b>⚠ Сума неповна.</b> {calls(cost.unknown)}</> : <><b>✓ Усі ціни відомі.</b></>}</p>
    <table className="w-full text-sm"><caption className="sr-only">З чого складається сума</caption><tbody>{cost.parts.map(p => <tr key={p.part} className="border-t border-p-line"><th scope="row" className="py-2 pr-3 text-left font-normal">{PART[p.part]}</th><td className="py-2 text-right tabular-nums">{money(p.total)}</td></tr>)}</tbody></table>
    <p className="text-[13px] text-p-muted">Дні витрат: {interval(cost)} Джерело: журнал платних викликів ШІ застосунку, долари США. Підписки й роботу людей не враховано.</p></div>;
}

/** What making this video cost. Not divided by views or hours: YouTube's rules leave that out (D-255). */
export function VideoCosts({ kind, videoId }: { kind: Kind; videoId: string }) {
  const [data, setData] = useState<VideoCost | null>(null), [error, setError] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    const a = await ask<VideoCost>(`${kind}/costs?video=${videoId}`, { signal }).catch(() => null);
    if (!a || signal?.aborted) return;
    if (a.ok) { setData(a.data); setError(""); } else setError(a.message);
  }, [kind, videoId]);
  useEffect(() => { const c = new AbortController(); void Promise.resolve().then(() => load(c.signal)); return () => c.abort(); }, [load]);
  return <section className={`${card} grid grid-cols-1 gap-3 break-words`}><h3 className="text-lg font-bold">Скільки коштувало зробити</h3>
    {error ? <Note tone="warn" title="Витрати не прочиталися" action={<button type="button" className={button} onClick={() => { setError(""); void load(); }}>Спробувати ще раз</button>}>{error}</Note>
      : !data ? <p role="status">Рахуємо витрати…</p>
        : data.state === "not_ours" ? <p className="text-sm">Це відео зроблене не в застосунку, тому його витрат ми не знаємо.</p>
          : <><p className="text-sm text-p-muted">Урок «{data.title}» з усіма переробками. Short із нього вже входить у цю суму.</p><CostTable cost={data.cost} />
            {data.shared && <p className="text-sm">Окремо є спільна підготовка курсу «{data.shared.title}» на {data.shared.lessons} модулів: <b>{money(data.shared.cost.total)}</b>. Між модулями її не ділимо.{data.shared.cost.unknown > 0 && ` ${calls(data.shared.cost.unknown)}`}</p>}</>}
  </section>;
}
