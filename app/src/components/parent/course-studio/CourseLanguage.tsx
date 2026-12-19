import Link from "next/link";

/** D-235 (Alex 2026-12-19): the Ukrainian and English versions of an adult course look different at a glance. */
export function CourseLanguageBadge({ language }: { language?: string | null }) {
  const english = language === "en";
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${english ? "bg-sky-100 text-sky-900" : "bg-amber-100 text-amber-900"}`}>{english ? "🇬🇧 English version" : "🇺🇦 Українська версія"}</span>;
}

/** The link from one language version of a course to the other. */
export function CourseVersionLink({ versionOf, englishId, from }: { versionOf?: string | null; englishId?: string | null; from?: string }) {
  const id = versionOf ?? englishId;
  if (!id) return null;
  const back = from ? `?from=${encodeURIComponent(from)}` : "";
  return <Link href={`/parent/studio/${id}${back}`} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">{versionOf ? "🇺🇦 Перейти до української версії →" : "🇬🇧 Перейти до англійської версії →"}</Link>;
}
