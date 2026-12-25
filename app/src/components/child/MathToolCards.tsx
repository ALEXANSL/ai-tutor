import Link from "next/link";

const CARD = "flex min-h-24 items-center gap-4 rounded-3xl border-b-4 px-5 py-4 transition-transform active:scale-[.98]";
const tint = (color: string) => ({ background: `color-mix(in srgb, ${color} 16%, var(--surface))`, borderColor: color });

/** D-258: the trainer and the handbook at the top of the child's maths page. */
export function MathToolCards() {
  return (
    <section aria-label="Тренажер і довідник" className="mb-7 grid gap-3 sm:grid-cols-2 sm:gap-4">
      <Link href="/trainer/multiplication" className={CARD} style={tint("var(--sun)")}>
        <span className="text-4xl" aria-hidden="true">⭐</span>
        <span><b className="block text-lg leading-tight">Таблиця множення</b><span className="mt-1 block text-sm text-muted">Гра: запали всі зірки на карті</span></span>
      </Link>
      <Link href="/handbook/math" className={CARD} style={tint("var(--sky)")}>
        <span className="text-4xl" aria-hidden="true">📒</span>
        <span><b className="block text-lg leading-tight">Довідник</b><span className="mt-1 block text-sm text-muted">Правила й приклади на одній картці</span></span>
      </Link>
    </section>
  );
}
