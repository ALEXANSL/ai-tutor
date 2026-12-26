"use client";

import Link from "next/link";
import { MathText } from "@/components/shared/MathText";
import type { HandbookStatus } from "@/lib/handbook";
import { HANDBOOK, HANDBOOK_SECTIONS, type HandbookCard } from "@/lib/math-handbook";
import { Handbook, type Book, type HandbookLesson } from "./Handbook";
import { HandbookPicture } from "./HandbookPicture";

const BOOK: Book<HandbookCard> = {
  path: "/handbook/math", title: "Довідник з математики", intro: "Коротко: правило, приклад і де легко помилитися.", color: "var(--sky)",
  placeholder: "Що шукаєш? Наприклад, знижка", notFound: "Нічого не знайшлося. Спробуй коротше слово, наприклад «дріб» або «коло».",
  cards: HANDBOOK, sections: HANDBOOK_SECTIONS, Body,
};

function Body({ card }: { card: HandbookCard }) {
  return (
    <>
      <div className={`mt-4 grid gap-6 ${card.picture ? "min-[760px]:grid-cols-[1.2fr_1fr]" : ""}`}>
        <div>
          <ul className="space-y-2.5">{card.rule.map(line => <li key={line} className="flex gap-3 text-base"><span className="mt-2.5 h-2.5 w-2.5 flex-none rounded-full bg-sky" aria-hidden="true" /><MathText text={line} /></li>)}</ul>
          {card.formula && <p className="mt-4 overflow-x-auto rounded-2xl bg-sky/15 px-4 py-4 text-center text-xl"><MathText text={card.formula} /></p>}
        </div>
        {card.picture && <HandbookPicture kind={card.picture} className="mx-auto w-full max-w-sm self-center" />}
      </div>
      <section className="mt-5 rounded-2xl bg-surface-alt px-4 py-4"><h2 className="mb-2 text-base">Приклад</h2>{card.example.map(line => <p key={line} className="overflow-x-auto py-1 text-base"><MathText text={line} /></p>)}</section>
      {card.careful && <p className="mt-4 rounded-2xl border-l-8 border-sun bg-sun/15 px-4 py-3 text-base"><b>Зверни увагу. </b><MathText text={card.careful} /></p>}
      {card.trainer && <Link href="/trainer/multiplication" className="mt-5 inline-flex min-h-14 items-center rounded-2xl bg-primary px-6 text-base font-extrabold text-[#2b1408]">⭐ Тренувати таблицю</Link>}
    </>
  );
}

export function MathHandbook(props: { statuses: Record<string, HandbookStatus> | null; lessons: Record<string, HandbookLesson[]>; back: { href: string; label: string } }) {
  return <Handbook book={BOOK} {...props} />;
}
