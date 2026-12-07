import Link from "next/link";
import { listSchoolEntries } from "@/server/eschool/store";
import { homeworkSummary } from "@/lib/homework-summary";
import { childTiles, sortedNav } from "@/core/registries/navigation";
import { sourceTypes } from "@/core/registries/learning";
import { uk } from "@/i18n/uk";
import { registerAll } from "@/modules";
import { requireChild } from "@/server/auth/guards";
import type { CourseGroupRow, SubjectRow } from "@/server/db/types";
import { forFamily, getFamilyTimezone } from "@/server/db/family-scope";
import { listUnlinkedMaterials } from "@/server/materials/other";
import { createUserClient } from "@/server/supabase/clients";
import { dayPartForHour, hourInTimeZone } from "@/server/time/dayPart";
import { subjectBrand } from "@/lib/subject-brand";
import { SubjectIcon } from "@/components/brand/SubjectIcon";
import { Vohnyk } from "@/components/brand/Vohnyk";

registerAll();

const tileBase = "flex min-h-24 flex-col items-center justify-center rounded-2xl border-2 border-transparent bg-surface-alt px-3 py-3.5 text-center";
/** Brand book v1: a subject tile is tinted with its subject colour, icon in a solid circle. */
const subjectTile = "flex min-h-32 flex-col items-center justify-center gap-2 rounded-3xl border-b-4 px-3 py-4 text-center transition-transform active:scale-[.97]";
const tint = (color: string) => ({ background: `color-mix(in srgb, ${color} 14%, var(--surface))`, borderColor: color });

/**
 * "Today" (mockup 02): greeting by nickname, empty plan for now, subject
 * tiles from data (8 MVP subjects inactive until their slices, 2 stubs with a
 * "coming soon" screen — US-3.4) and the inactive modules tile (US-11.8 KP-3).
 *
 * E-22 (US-22.2 КП-5, ADR-030, VP-52): since kind was added to `subjects`,
 * the list splits into school subjects (unchanged grey-tile behaviour below)
 * and a new "Курси" section that only ever renders a course passing
 * `active && (!group_id || group.active)` — an inactive course, or one whose
 * group is inactive, is simply absent from the array, never a grey tile.
 */
export default async function TodayPage() {
  const { ctx, profile } = await requireChild();
  const supabase = await createUserClient();
  const [{ data: subjects }, { data: groups }, otherMaterials, timeZone] = await Promise.all([
    supabase
      .from("subjects")
      .select("id, code, name_uk, active, is_stub, sort_order, config, kind, group_id")
      .order("sort_order")
      .returns<SubjectRow[]>(),
    supabase.from("course_groups").select("id, owner_family_id, name_uk, active, sort_order").returns<CourseGroupRow[]>(),
    listUnlinkedMaterials(ctx.familyId),
    getFamilyTimezone(forFamily(ctx.familyId)),
  ]);
  const homework = await listSchoolEntries(ctx.familyId, profile.id).then(r => homeworkSummary(r.entries)).catch(() => null);
  // D-166: overdue homework is never mixed into the child home.
  const urgent = homework ? homework.today : 0;
  const dayPart = dayPartForHour(hourInTimeZone(new Date(), timeZone));
  const groupById = new Map((groups ?? []).map((g) => [g.id, g]));
  const schoolSubjects = (subjects ?? []).filter((s) => s.kind === "school_subject");
  const courses = (subjects ?? [])
    .filter((s) => s.kind === "course")
    .filter((s) => {
      const group = s.group_id ? groupById.get(s.group_id) : null;
      const groupOk = !s.group_id || (group?.active ?? false);
      return s.active && groupOk;
    });
  const t = uk.child.today;

  return (
    <div className="pb-28">
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-2 pr-40">
        <div className="flex items-center gap-3.5">
          <Vohnyk mood="joy" className="h-16 w-16 flex-none" />
          <div>
          <h1 className="mb-1 text-2xl font-extrabold">{t.greeting(profile.nickname ?? "", dayPart)}</h1>
          <p className="text-sm text-muted">{t.subtitle}</p>
          </div>
        </div>
      </header>

      <nav className="flex flex-wrap gap-2.5 px-6 pb-3.5">
        <Link href="/school" className="flex min-h-12 items-center gap-1.5 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">📅 Шкільний щоденник і ДЗ</Link>
        <Link href="/library" className="flex min-h-12 items-center gap-1.5 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">📚 Бібліотека й аудіокниги</Link>
        <Link href="/library#videos" className="flex min-h-12 items-center gap-1.5 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">🎬 Відео</Link>
        <Link href="/my-tutor" className="flex min-h-12 items-center gap-1.5 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">
          {t.myTutor}
        </Link>
        <Link href="/about-ai" className="flex min-h-12 items-center gap-1.5 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">
          {t.aboutAi}
        </Link>
        <Link href="/friend" className="flex min-h-12 items-center gap-1.5 rounded-2xl border border-line bg-surface px-4 text-sm font-bold">
          {t.friend}
        </Link>
      </nav>

      <main className="grid grid-cols-1 gap-5 px-6 pt-3 landscape:min-[900px]:grid-cols-[1.15fr_0.85fr] landscape:min-[900px]:items-start">
        {/* D-132: the main card shows real homework instead of a fixed "plan is coming" text. */}
        <section className="rounded-[22px] bg-[linear-gradient(120deg,var(--accent-voice),var(--primary))] p-6 text-white shadow-lg">
          {homework && homework.open.length > 0 ? (
            <>
              <b className="block text-lg">{urgent > 0 ? `Домашні завдання на сьогодні: ${urgent}` : "Що задали найближчим часом"}</b>
              <ul className="mt-3 space-y-2">
                {homework.open.map((item) => (
                  <li key={item.id}>
                    <Link href={item.href} className="block rounded-2xl bg-white/15 px-4 py-3 text-sm">
                      <b>{item.subject}</b> · {item.due}
                      {item.text && <span className="mt-0.5 block line-clamp-2 opacity-90">{item.text}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href="/school" className="mt-3 inline-flex min-h-12 items-center rounded-2xl bg-white px-5 text-base font-bold text-primary">Усі завдання в щоденнику</Link>
            </>
          ) : (
            <>
              <b className="block text-lg">Домашніх завдань зараз немає</b>
              <span className="text-sm opacity-90">Обери предмет і відкрий урок, який хочеш повторити.</span>
            </>
          )}
        </section>

        <aside className="rounded-[22px] border border-line bg-surface p-4.5">
          <h2 className="mb-1 text-lg font-bold">{t.subjectsTitle}</h2>
          <p className="mb-3.5 text-sm text-muted">{t.subjectsSubtitle}</p>
          <div className="grid grid-cols-2 gap-2.5 min-[1200px]:grid-cols-3">
            {schoolSubjects.map((s) => {
              const brand = subjectBrand(s.name_uk);
              const label = (
                <>
                  <SubjectIcon icon={brand.icon} color={brand.color} />
                  <b className="block text-[17px] leading-tight">{s.config.shortNameUk ?? s.name_uk}</b>
                </>
              );
              if (s.is_stub) {
                return (
                  <Link key={s.id} href={`/soon/${s.code}`} className={`${subjectTile} opacity-60`} style={tint(brand.color)}>
                    {label}
                    <span className="text-[14px] text-muted">{t.soon}</span>
                  </Link>
                );
              }
              if (s.active) {
                // S4: an activated subject opens the child's own minimal subject
                // screen — "Почати урок" (the S3 "тато-only" restriction is lifted).
                return (
                  <Link key={s.id} href={`/subject/${s.id}`} className={subjectTile} style={tint(brand.color)}>
                    {label}
                  </Link>
                );
              }
              // D-132: an inactive subject is not shown as a grey tile that does nothing.
              return null;
            })}
            {sortedNav(childTiles.list()).map((tile) => (
              <div key={tile.key} aria-disabled="true" className={`${tileBase} cursor-default opacity-55`}>
                <span className="mb-1.5 block text-2xl" aria-hidden="true">
                  {tile.icon}
                </span>
                <b className="block text-[14px]">{tile.label}</b>
                <span className="text-[14px] text-muted">{t.soon}</span>
              </div>
            ))}
          </div>

          {courses.length > 0 && (
            <>
              <h2 className="mt-5 mb-1 text-lg font-bold">{t.coursesTitle}</h2>
              <p className="mb-3.5 text-sm text-muted">{t.coursesSubtitle}</p>
              <div className="grid grid-cols-2 gap-2.5 min-[1200px]:grid-cols-3">
                {courses.map((c) => {
                  const brand = subjectBrand(c.name_uk);
                  return (
                  <Link key={c.id} href={`/subject/${c.id}`} className={`${subjectTile} relative`} style={tint(brand.color)}>
                    <span className="absolute top-1.5 right-1.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[14px] font-bold text-primary">
                      {t.courseBadge}
                    </span>
                    <SubjectIcon icon={brand.icon} color={brand.color} />
                    <b className="block text-[17px] leading-tight">{c.config.shortNameUk ?? c.name_uk}</b>
                  </Link>
                  );
                })}
              </div>
            </>
          )}

          {/* E-23 (US-23.1, D-105, ВП-56 "б"): collapsed/less-prominent block below the
              main sections — not shown at all when empty (КП-7). */}
          {otherMaterials.length > 0 && (
            <details className="mt-5 rounded-2xl border border-line bg-surface-alt p-3.5">
              <summary className="cursor-pointer text-sm font-bold">{t.otherTitle}</summary>
              <p className="mt-1.5 mb-3 text-xs text-muted">{t.otherSubtitle}</p>
              <div className="grid grid-cols-2 gap-2.5 min-[1200px]:grid-cols-3">
                {otherMaterials.map((m) => (
                  <Link key={m.id} href={`/material/${m.id}`} className={`${tileBase} border-secondary`}>
                    <span className="mb-1.5 block text-2xl" aria-hidden="true">
                      {sourceTypes.get(m.kind)?.icon ?? "📄"}
                    </span>
                    <b className="block text-[14px]">{m.title ?? m.name}</b>
                  </Link>
                ))}
              </div>
            </details>
          )}
        </aside>
      </main>
    </div>
  );
}
