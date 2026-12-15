"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { NavItem } from "@/core/registries/navigation";
import { uk } from "@/i18n/uk";
import { BrandMark } from "@/components/brand/BrandMark";
import { badgeCount } from "@/lib/notification-priority";
import { SectionIcon } from "./SectionIcon";

/**
 * Cabinet menu from the navigation registry (docs/04 §11.2, mockup 10).
 * On phones (<820px) it is hidden behind a hamburger with an overlay.
 */
export function Sidebar({
  items,
  unread,
  footer,
  headerEnd,
}: {
  items: NavItem[];
  unread: number;
  footer: React.ReactNode;
  /** Parent-mode mark and theme switch, shown in the phone top bar. */
  headerEnd?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const t = uk.parent.shell;

  const under = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}?`);
  const isActive = (item: NavItem) =>
    (item.href === "/parent" ? pathname === "/parent" : !!item.href && under(item.href)) || (item.match ?? []).some(under);

  return (
    <>
      {/* Phones: one top bar with the menu button, the logo and the parent-mode mark. */}
      <header className="sticky top-0 z-50 flex min-h-14 items-center gap-3 border-b border-p-line bg-p-surface px-3 min-[820px]:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t.menu}
          className="flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-p-line text-lg text-p-text"
        >
          ☰
        </button>
        <BrandMark compact />
        <div className="ml-auto flex items-center gap-2">{headerEnd}</div>
      </header>
      {open && (
        <div className="fixed inset-0 z-[85] bg-black/45 min-[820px]:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
      )}
      <aside
        className={`${open ? "fixed inset-y-0 left-0 z-[90] flex h-dvh w-[82vw] max-w-[300px] shadow-2xl" : "hidden"} min-h-0 flex-col gap-1 border-r border-p-line bg-p-surface px-3.5 py-5 min-[820px]:sticky min-[820px]:top-0 min-[820px]:flex min-[820px]:h-dvh min-[820px]:w-60`}
      >
        <div className="mb-2 flex justify-end min-[820px]:hidden">
          <button type="button" onClick={() => setOpen(false)} aria-label={t.closeMenu} className="h-11 w-11 text-2xl text-p-muted">
            ✕
          </button>
        </div>
        <div className="hidden px-2.5 pb-4 min-[820px]:block">
          <BrandMark />
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" aria-label={t.menu}>
          {items.map((item) =>
            item.href ? (
              <Link
                key={item.key}
                href={item.href}
                // Speed (2026-12-08): without this every cabinet page prefetched all ~12 menu
                // sections at once — a dozen server renders and ~50 database calls per click.
                prefetch={false}
                onClick={() => setOpen(false)}
                aria-current={isActive(item) ? "page" : undefined}
                className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-[15px] font-semibold ${
                  isActive(item) ? "bg-[color-mix(in_srgb,var(--p-primary)_12%,transparent)] text-p-primary" : "text-p-muted"
                }`}
              >
                {/* D-199: the same coloured section icons as the cards on the overview. */}
                {item.color ? <SectionIcon section={item.key} color={item.color} fallback={item.icon} className="h-7 w-7" /> : <span aria-hidden="true">{item.icon}</span>}{" "}
                {item.label}
                <Pending />
                {/* Audit finding 6: only what needs a decision, in a calm colour (red is for alarms). */}
                {item.badge === "unread_notifications" && unread > 0 && (
                  <span className="ml-auto rounded-full bg-p-primary px-2 text-[12px] text-white" aria-label={t.needsDecisionBadge(unread)}>
                    {badgeCount(unread)}
                  </span>
                )}
              </Link>
            ) : (
              // Inactive placeholder: no link, no tooltip, nothing opens (US-11.8 KP-2).
              <span
                key={item.key}
                aria-disabled="true"
                className="flex min-h-11 cursor-default items-center gap-2.5 rounded-xl px-3 text-sm font-semibold text-p-muted opacity-50 select-none"
              >
                <span aria-hidden="true">{item.icon}</span> {item.label}
              </span>
            ),
          )}
        </nav>
        <div className="mt-auto pt-4">{footer}</div>
      </aside>
    </>
  );
}

/** Shown inside a menu link from the click until the section opens: the click always gets an answer. */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span role="status" aria-label="Відкриваємо…" className="h-4 w-4 flex-none animate-spin rounded-full border-2 border-p-line border-t-p-primary" />
  ) : null;
}
