"use client";

import Link from "next/link";
import type { HandbookStatus } from "@/lib/handbook";
import { UKR_HANDBOOK, UKR_SECTIONS, type UkrCard } from "@/lib/ukr-handbook";
import { Handbook, type Book, type HandbookLesson } from "./Handbook";
import { UkrPicture } from "./UkrPicture";

const BOOK: Book<UkrCard> = {
  path: "/handbook/ukrainian", title: "Довідник з української мови", intro: "Коротко: правило, приклад і де легко помилитися.", color: "#F2A900",
  placeholder: "Що шукаєш? Наприклад, апостроф", notFound: "Нічого не знайшлося. Спробуй коротше слово, наприклад «дефіс» або «відмінок».",
  cards: UKR_HANDBOOK, sections: UKR_SECTIONS, Body,
};

/** `**…**` marks the letters to look at: bold and underlined, so colour is not the only sign. */
function Marked({ text }: { text: string }) {
  return <>{text.split("**").map((part, i) => (i % 2 ? <b key={i} className="font-extrabold text-primary-text underline decoration-2 underline-offset-4">{part}</b> : part))}</>;
}

function Body({ card }: { card: UkrCard }) {
  return (
    <>
      <div className={`mt-4 grid gap-6 ${card.picture ? "min-[760px]:grid-cols-[1.2fr_1fr]" : ""}`}>
        <ul className="space-y-2.5">{card.rule.map(line => <li key={line} className="flex gap-3 text-lg"><span className="mt-2.5 h-2.5 w-2.5 flex-none rounded-full bg-sun" aria-hidden="true" /><span><Marked text={line} /></span></li>)}</ul>
        {card.picture && <UkrPicture kind={card.picture} className="mx-auto w-full max-w-sm self-center" />}
      </div>
      {card.table && (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-left text-[17px]">
            <thead className="bg-surface-alt"><tr>{card.table.head.map((cell, i) => <th key={i} scope="col" className="px-3 py-2.5 font-bold">{cell}</th>)}</tr></thead>
            <tbody>{card.table.rows.map((row, r) => <tr key={r} className="border-t border-line">{row.map((cell, i) => (i ? <td key={i} className="px-3 py-2.5">{cell}</td> : <th key={i} scope="row" className="px-3 py-2.5 font-bold">{cell}</th>))}</tr>)}</tbody>
          </table>
        </div>
      )}
      <section className="mt-5 rounded-2xl bg-surface-alt px-4 py-4"><h2 className="mb-2 text-base">Приклад</h2>{card.example.map(line => <p key={line} className="py-1 text-lg"><Marked text={line} /></p>)}</section>
      {card.careful && <p className="mt-4 rounded-2xl border-l-8 border-sun bg-sun/15 px-4 py-3 text-lg"><b>Зверни увагу. </b><Marked text={card.careful} /></p>}
      {card.trainer && <Link href={`/trainer/ukrainian?rule=${card.trainer}`} className="mt-5 inline-flex min-h-14 items-center rounded-2xl bg-primary px-6 text-base font-extrabold text-[#2b1408]">✍️ Потренувати правило</Link>}
    </>
  );
}

export function UkrHandbook(props: { statuses: Record<string, HandbookStatus> | null; lessons: Record<string, HandbookLesson[]>; back: { href: string; label: string } }) {
  return <Handbook book={BOOK} {...props} />;
}
