import Link from "next/link";
import { SubjectToolCards } from "@/components/child/SubjectToolCards";
import { requireChild } from "@/server/auth/guards";

export const metadata = { title: "Тренажери й довідники" };

/** D-259: every trainer and handbook in one place, so the home screen needs a single button. */
export default async function PracticePage() {
  await requireChild();
  return (
    <main className="mx-auto max-w-4xl px-4 pt-5 pb-28 sm:px-6">
      <Link href="/today" className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-muted underline">← На головну</Link>
      <h1 className="mb-5 text-2xl">Тренажери й довідники</h1>
      <h2 className="mb-3 text-lg">Українська мова</h2>
      <SubjectToolCards subject="ukrLang" />
      <h2 className="mb-3 text-lg">Математика</h2>
      <SubjectToolCards subject="math" />
    </main>
  );
}
