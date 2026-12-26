import Link from "next/link";

const CARD = "flex min-h-24 items-center gap-4 rounded-3xl border-b-4 px-5 py-4 transition-transform active:scale-[.98]";
const tint = (color: string) => ({ background: `color-mix(in srgb, ${color} 16%, var(--surface))`, borderColor: color });
const TOOLS = {
  math: { trainer: "/trainer/multiplication", icon: "⭐", title: "Таблиця множення", hint: "Гра: запали всі зірки на карті", handbook: "/handbook/math" },
  ukrLang: { trainer: "/trainer/ukrainian", icon: "✍️", title: "Тренажер правопису", hint: "Гра: одне правило, одна зірка", handbook: "/handbook/ukrainian" },
} as const;
export const hasTools = (icon: string): icon is keyof typeof TOOLS => icon in TOOLS;

/** D-258, D-259: the trainer and the handbook at the top of the child's maths and Ukrainian pages. */
export function SubjectToolCards({ subject }: { subject: keyof typeof TOOLS }) {
  const { trainer, icon, title, hint, handbook } = TOOLS[subject];
  return (
    <section aria-label="Тренажер і довідник" className="mb-7 grid gap-3 sm:grid-cols-2 sm:gap-4">
      <Link href={trainer} className={CARD} style={tint("var(--sun)")}>
        <span className="text-4xl" aria-hidden="true">{icon}</span>
        <span><b className="block text-lg leading-tight">{title}</b><span className="mt-1 block text-sm text-muted">{hint}</span></span>
      </Link>
      <Link href={handbook} className={CARD} style={tint("var(--sky)")}>
        <span className="text-4xl" aria-hidden="true">📒</span>
        <span><b className="block text-lg leading-tight">Довідник</b><span className="mt-1 block text-sm text-muted">Правила й приклади на одній картці</span></span>
      </Link>
    </section>
  );
}
