"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { makeLessonDeck } from "@/app/actions/narrated-decks";

export interface LessonDeckState { id: string; label: string }

const looks = {
  button: "inline-flex min-h-11 items-center rounded-xl border-2 border-p-primary px-3 font-bold text-p-primary disabled:opacity-60",
  menu: "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-[15px] font-semibold hover:bg-p-bg disabled:opacity-60",
};

/** One narrated presentation per old lesson: open it if it exists, otherwise
 * make it once (paid: slide plan, pictures and narration). */
export function LessonDeckButton({ subjectId, topicId, title, deck, variant = "button" }: { subjectId: string; topicId: string; title: string; deck?: LessonDeckState; variant?: keyof typeof looks }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  if (deck) return <Link href={`/parent/studio/presentations/${deck.id}`} className={looks[variant]}>▶ Презентація · {deck.label}</Link>;
  return <span className="flex flex-col gap-1">
    <button type="button" disabled={pending} aria-label={`Зробити презентацію з озвучкою: ${title}`} title="Слайди з картинками й озвучкою з тексту уроку. Близько $0,50–1 і 5% місячного ліміту озвучки." onClick={() => { setError(""); start(async () => {
      try { const id = await makeLessonDeck(subjectId, topicId); window.location.assign(`/parent/studio/presentations/${id}`); }
      catch (e) { setError(e instanceof Error ? e.message : "Не вдалося почати презентацію."); }
    }); }} className={looks[variant]}>{pending ? "Ставлю в чергу…" : variant === "menu" ? "Зробити презентацію з озвучкою (~$0,50–1)" : "🎞 Зробити презентацію"}</button>
    {error && <span role="alert" className="px-3 text-xs text-p-danger">{error}</span>}
  </span>;
}
