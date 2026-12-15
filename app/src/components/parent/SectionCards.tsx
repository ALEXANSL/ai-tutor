import Link from "next/link";
import { badgeCount } from "@/lib/notification-priority";
import { SectionIcon } from "./SectionIcon";

export interface SectionCard {
  key: string;
  href: string;
  label: string;
  /** Emoji used only when the section has no drawn icon yet. */
  icon: string;
  color: string;
  /** One line under the title: the live state when there is one, else what the section is for. */
  line: string;
  /** Things waiting for the parent there; 0 shows no badge. */
  count: number;
  countLabel: string;
}

/**
 * Alex 2026-12-15 (D-199): the cabinet home is a set of section cards, like the subject
 * tiles on the child's home — each with its colour, icon and the one thing that matters now.
 */
export function SectionCards({ cards }: { cards: SectionCard[] }) {
  return (
    <nav aria-label="Розділи кабінету" className="mb-6 grid grid-cols-2 gap-3 min-[600px]:grid-cols-3 min-[1100px]:grid-cols-4">
      {cards.map(card => (
        <Link
          key={card.key}
          href={card.href}
          prefetch={false}
          className="relative flex min-h-36 flex-col items-center justify-center gap-2 rounded-3xl border-b-4 px-3 py-4 text-center transition-transform active:scale-[.97]"
          style={{ background: `color-mix(in srgb, ${card.color} 13%, var(--p-surface))`, borderColor: card.color }}
        >
          {card.count > 0 && (
            <span className="absolute top-2 right-2 rounded-full bg-p-primary px-2 py-0.5 text-[12px] font-bold text-white" aria-label={`${card.countLabel}: ${card.count}`}>
              {badgeCount(card.count)}
            </span>
          )}
          <SectionIcon section={card.key} color={card.color} fallback={card.icon} />
          <b className="block text-[16px] leading-tight">{card.label}</b>
          {card.line && <span className="text-[12.5px] leading-snug text-p-muted">{card.line}</span>}
        </Link>
      ))}
    </nav>
  );
}
