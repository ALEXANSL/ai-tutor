import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand/BrandMark";
import { CONTACT_EMAIL } from "@/components/landing/Landing";

/**
 * D-249: public legal pages (privacy policy, terms) that Google asks for in the
 * YouTube API audit and on the OAuth consent screen. Readable without signing in.
 */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" aria-label="AI-TUTOR"><BrandMark compact /></Link>
          <nav className="flex gap-4 text-sm text-muted">
            <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
            <Link href="/terms" className="underline underline-offset-4">Terms</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 leading-relaxed sm:px-6 [&_h2]:mb-2 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc [&_p]:mb-3 [&_ul]:mb-3 [&_a]:underline [&_a]:underline-offset-4">
        <h1 className="mb-1 text-3xl font-extrabold">{title}</h1>
        <p className="text-sm text-muted">Last updated / Оновлено: {updated}</p>
        {children}
        <h2>Contact / Контакти</h2>
        <p><a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
      </main>
    </div>
  );
}
