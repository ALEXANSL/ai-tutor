import { Analytics } from "@vercel/analytics/next";
import Link from "next/link";
import { BrandMark } from "@/components/brand/BrandMark";
import { SubjectIcon } from "@/components/brand/SubjectIcon";
import { Vohnyk } from "@/components/brand/Vohnyk";
import { uk } from "@/i18n/uk";
import { subjectBrand } from "@/lib/subject-brand";

export const YOUTUBE_URL = "https://www.youtube.com/@AI-TUTOR-UA";
export const CONTACT_EMAIL = "aitutorua@gmail.com";

const HOW_COLORS = ["#3BA9FF", "#7C6CF0", "#2EC4B6"];

/**
 * D-187: the public face of https://aitutorua.com for visitors who are not signed in.
 * Tells the channel story (a dad makes lessons for his daughter and shares them with
 * Ukrainian kids worldwide), points to YouTube and the feedback e-mail. Sign-in sits
 * in the top-right corner, as on most sites; the app itself stays family-only.
 */
export function Landing() {
  const t = uk.landing;
  return (
    <div className="min-h-screen bg-bg text-text">
      {/* D-202: cookieless visit counter (Vercel Web Analytics), only on the public landing page;
          the family app itself is never tracked. */}
      <Analytics />
      <header className="sticky top-0 z-10 border-b border-line/70 bg-bg/90 backdrop-blur">
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <Link href="/" aria-label="AI-TUTOR">
            <BrandMark />
          </Link>
          <Link
            href="/login"
            data-testid="landing-sign-in"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-text/80 px-5 text-base font-bold transition hover:bg-text hover:text-bg focus-visible:outline-3 focus-visible:outline-focus"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
              <path d="M10 17l5-5-5-5M15 12H3M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t.signIn}
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 pt-10 pb-14 sm:px-6 md:grid-cols-[1.25fr_1fr] md:pt-16 md:pb-20">
          <div>
            <p className="mb-4 inline-block rounded-full bg-surface-alt px-4 py-1.5 text-sm font-bold text-primary">{t.kicker}</p>
            <h1 className="mb-5 font-display text-[27px] leading-[1.15] font-extrabold tracking-tight sm:text-[42px]">{t.title}</h1>
            <p className="mb-8 max-w-xl text-lg leading-relaxed text-muted">{t.lead}</p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <a
                href={YOUTUBE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-14 items-center justify-center gap-2.5 rounded-[18px] bg-primary px-6 text-lg font-bold text-white transition hover:bg-primary-press active:scale-[0.98]"
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true">
                  <rect x="2" y="5" width="20" height="14" rx="4" fill="currentColor" />
                  <path d="M10 9l5 3-5 3z" fill="#FF7A50" />
                </svg>
                {t.watch}
              </a>
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="inline-flex min-h-14 items-center justify-center rounded-[18px] bg-surface-alt px-6 text-lg font-bold text-text active:scale-[0.98]"
              >
                {t.write}
              </a>
            </div>
          </div>
          <div className="relative mx-auto flex aspect-square w-full max-w-[380px] items-center justify-center">
            <span aria-hidden className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,#FFC53D55,transparent_60%),radial-gradient(circle_at_70%_75%,#7C6CF040,transparent_60%)]" />
            <span aria-hidden className="absolute top-6 left-4 h-14 w-14 rounded-2xl bg-sky/80 rotate-[-10deg]" />
            <span aria-hidden className="absolute right-6 bottom-10 h-10 w-10 rounded-full bg-secondary/80" />
            <span aria-hidden className="absolute right-10 top-12 h-6 w-6 rounded-full bg-sun" />
            <Vohnyk mood="joy" className="relative h-[72%] w-[72%] drop-shadow-[0_18px_30px_rgba(255,122,80,0.35)]" title="Вогник" />
          </div>
        </section>

        <section className="bg-surface py-14">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="mb-8 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">{t.howTitle}</h2>
            <ul className="grid gap-5 md:grid-cols-3">
              {t.how.map((item, i) => (
                <li key={item.title} className="rounded-[24px] border border-line bg-bg p-6">
                  <span aria-hidden className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl font-display text-lg font-extrabold text-white" style={{ background: HOW_COLORS[i] }}>
                    {i + 1}
                  </span>
                  <h3 className="mb-2 text-xl font-extrabold">{item.title}</h3>
                  <p className="leading-relaxed text-muted">{item.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="mb-4 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">{t.whoTitle}</h2>
          <p className="mb-8 max-w-3xl text-lg leading-relaxed text-muted">{t.whoText}</p>
          <ul aria-label={t.subjectsLabel} className="flex flex-wrap gap-3">
            {t.subjects.map((name) => {
              const { icon, color } = subjectBrand(name);
              return (
                <li key={name} className="flex items-center gap-2 rounded-full border border-line bg-surface py-1.5 pr-4 pl-1.5 font-bold">
                  <SubjectIcon icon={icon} color={color} className="h-8 w-8" />
                  {name}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-[28px] bg-night p-7 text-white sm:p-9">
              <h2 className="mb-3 font-display text-2xl font-extrabold tracking-tight">{t.contactTitle}</h2>
              <p className="mb-6 leading-relaxed text-white/80">{t.contactText}</p>
              <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex min-h-12 items-center rounded-full bg-white px-5 text-lg font-bold text-[#1B1830] break-all">
                {CONTACT_EMAIL}
              </a>
            </div>
            <div className="rounded-[28px] border border-line bg-surface p-7 sm:p-9">
              <h2 className="mb-3 font-display text-2xl font-extrabold tracking-tight">{t.appTitle}</h2>
              <p className="mb-6 leading-relaxed text-muted">{t.appText}</p>
              <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="font-bold text-primary underline underline-offset-4">
                youtube.com/@AI-TUTOR-UA
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>{t.footer}</span>
          <span className="flex flex-wrap gap-4">
            <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">{CONTACT_EMAIL}</a>
            <Link href="/privacy" className="underline underline-offset-4">{t.privacy}</Link>
            <Link href="/terms" className="underline underline-offset-4">{t.terms}</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
