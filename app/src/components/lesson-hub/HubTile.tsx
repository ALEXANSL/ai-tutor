"use client";
import type { Ref } from "react";
import type { HubView } from "@/lib/lesson-hub";
import { TileArt } from "./TileArt";

export type TileState = "new" | "active" | "done";
/** Tile colours of the mockup: fixed pastels with dark ink, readable in both themes. */
const COLOURS: Record<HubView, [string, string]> = { lesson: ["#c7e7ff", "#a1ccec"], mission: ["#ffe6a5", "#f5cb70"], chat: ["#e0d8ff", "#c8baf9"], homework: ["#baf0e4", "#8ad9c9"] };

/** The whole tile is one button. State is told in words as well as by the mark, never by colour alone. */
export function HubTile({ view, title, note, action, state, wide, onOpen, ref }: { view: HubView; title: string; note: string; action: string; state: TileState; wide?: boolean; onOpen: () => void; ref?: Ref<HTMLButtonElement> }) {
  const [face, edge] = COLOURS[view];
  return <button ref={ref} type="button" data-tile={view} data-state={state} onClick={onOpen} style={{ background: face, boxShadow: `0 5px 0 ${edge}` }}
    className={"group relative flex min-h-44 min-w-0 flex-col items-start justify-between gap-1.5 overflow-hidden rounded-3xl p-3.5 text-left text-[#211e40] transition duration-150 hover:-translate-y-0.5 active:translate-y-1 sm:p-6 " + (wide ? "min-[19rem]:col-span-2" : "")}>
    <span className="order-3 text-sm font-bold sm:order-none">{note}</span>
    <TileArt view={view} className={"order-1 h-14 w-14 transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3 sm:absolute sm:top-1/2 sm:right-5 sm:order-none sm:h-28 sm:w-28 " + (state === "done" ? "sm:-translate-y-[38%]" : "sm:-translate-y-1/2")} />
    <span className="order-2 max-w-full text-lg leading-tight font-extrabold break-words sm:order-none sm:max-w-[60%] sm:text-2xl">{title}</span>
    <span className="order-4 rounded-full bg-white/80 px-3 py-1.5 text-sm font-bold whitespace-nowrap sm:order-none sm:px-4 sm:py-2">{action} <span aria-hidden="true">→</span></span>
    {state === "done" && <span className="absolute top-3 right-3 inline-flex items-center rounded-full bg-[#146b5f] px-2.5 py-1 text-xs font-bold text-white"><span aria-hidden="true">✓</span><span className="sr-only min-[24rem]:not-sr-only min-[24rem]:ml-1">Готово</span></span>}
  </button>;
}
