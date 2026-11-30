import { StudioWorkQueue } from "@/components/parent/studio/StudioWorkQueue";
import { StudioImports } from "@/components/parent/studio/StudioImports";
import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { studioCatalog } from "@/server/studio/catalog";
import { listStudioFormDrafts } from "@/server/studio/drafts";
import { studioActive, studioStateLabels } from "@/lib/studio";
import { StudioAccessButton } from "@/components/parent/studio/StudioAccessButton";
import { PageTitle, parentInput, parentButton } from "../ui";
import { StudioSchoolDay } from "@/components/parent/studio/StudioSchoolDay";
import { voiceActor } from "@/server/voice/service";
import { listSchoolEntries, readSchoolConnection } from "@/server/eschool/store";
import { listDecks } from "@/server/decks/store";
import { schoolDay } from "@/lib/school-day";
import { schoolWeek } from "@/lib/school-week";
import { schoolSubjectCandidates } from "@/lib/eschool-subject-match";
import { forFamily } from "@/server/db/family-scope";
import { listPrepQueues, subjectBaseMaterials } from "@/server/studio/prep-queue";
import { WeekPrep, type WeekPrepDay } from "@/components/parent/studio/WeekPrep";
import { PrepQueueList } from "@/components/parent/studio/PrepQueueList";
export const maxDuration = 300;
export default async function StudioPage({ searchParams }: { searchParams: Promise<{ q?: string; subject?: string; page?: string; tab?: string; date?: string; week?: string }> }) {
  const { familyId } = await requireParentAccess(); const filters = await searchParams;
  const activeTab = filters.tab === "course" || filters.tab === "video" || filters.tab === "book" || filters.tab === "materials" ? "imports" : filters.tab === "school" ? "school" : filters.tab === "week" ? "week" : "catalog";
  const tabClass = (active: boolean) => `inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-bold ${active ? "border-p-primary bg-[color-mix(in_srgb,var(--p-primary)_12%,transparent)] text-p-primary" : "border-p-line"}`;
  const tabs = <nav aria-label="Робота з матеріалами" className="mb-5 flex flex-wrap gap-2"><Link href="/parent/studio" aria-current={activeTab === "catalog" ? "page" : undefined} className={tabClass(activeTab === "catalog")}>Мої чернетки й версії</Link><Link href="/parent/studio?tab=school" aria-current={activeTab === "school" ? "page" : undefined} className={tabClass(activeTab === "school")}>Школа на завтра</Link><Link href="/parent/studio?tab=week" aria-current={activeTab === "week" ? "page" : undefined} className={tabClass(activeTab === "week")}>Підготовка на тиждень</Link><Link href="/parent/studio/new" className={tabClass(false)}>Створити з ідеї або матеріалів</Link><Link href="/parent/studio?tab=course" aria-current={activeTab === "imports" ? "page" : undefined} className={tabClass(activeTab === "imports")}>Додати файли, ZIP і відео</Link><Link href="/parent/studio/presentations" className={tabClass(false)}>Презентації з озвученням</Link></nav>;
  if (filters.tab === "course" || filters.tab === "video" || filters.tab === "book" || filters.tab === "materials") return <div className="mx-auto max-w-6xl"><PageTitle>Майстерня ШІ</PageTitle>{tabs}<StudioImports familyId={familyId} tab={filters.tab} /></div>;
  if (activeTab === "school") {
    const { child } = await voiceActor(familyId);
    const [{ connection }, records, decks] = await Promise.all([readSchoolConnection(familyId, child.id), listSchoolEntries(familyId, child.id), listDecks(familyId).catch(() => [])]);
    const deckTopics = new Set(decks.flatMap(deck => deck.topicId ? [deck.topicId] : []));
    return <div className="mx-auto max-w-6xl"><PageTitle>Майстерня ШІ</PageTitle>{tabs}<StudioSchoolDay day={schoolDay(records.entries, filters.date)} deckTopics={deckTopics} connected={!!connection?.lastSync || records.entries.length > 0} /></div>;
  }
  if (activeTab === "week") {
    const { child } = await voiceActor(familyId);
    const [records, bases, subjectRows, queues] = await Promise.all([
      listSchoolEntries(familyId, child.id), subjectBaseMaterials(familyId),
      forFamily(familyId).select("subjects", "id,name").eq("kind", "school_subject").eq("active", true).returns<{ id: string; name: string }[]>(),
      listPrepQueues(familyId).catch(() => []),
    ]);
    const week = schoolWeek(records.entries, filters.week);
    const subjects = subjectRows.data ?? [];
    const baseFor = (entry: { subjectId: string | null; source: { subject: string } }) => {
      const matches = entry.subjectId ? [] : schoolSubjectCandidates(entry.source.subject, subjects);
      const id = entry.subjectId ?? (matches.length === 1 ? matches[0]!.id : null);
      return id ? bases.get(id) ?? null : null;
    };
    const text = (view: { entry: { source: { text: string; topic: string } } }) => (view.entry.source.text.trim() || view.entry.source.topic.trim()).slice(0, 400);
    const days: WeekPrepDay[] = week.days.map(day => ({ date: day.date, rows: [
      ...day.lessons.map(({ lesson, homework }) => ({ key: lesson.id, date: day.date, lessonId: lesson.id, homework: homework.map(item => ({ id: item.id, text: text(item) })), subject: lesson.entry.source.subject, topic: lesson.entry.source.topic.trim().slice(0, 300), time: [lesson.entry.source.schedule?.number ? `${lesson.entry.source.schedule.number} урок` : null, lesson.entry.source.schedule?.start].filter(Boolean).join(" · "), hasLesson: !!lesson.entry.lessonHref, base: baseFor(lesson.entry) })),
      ...day.unscheduled.map(item => ({ key: item.id, date: day.date, lessonId: null, homework: [{ id: item.id, text: text(item) }], subject: item.entry.source.subject, topic: "", time: "", hasLesson: false, base: baseFor(item.entry) })),
    ] }));
    const weekLabel = (monday: string) => new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${monday}T00:00:00Z`));
    const chip = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";
    return <div className="mx-auto max-w-6xl"><PageTitle>Майстерня ШІ</PageTitle>{tabs}
      <PrepQueueList queues={queues} />
      <nav aria-label="Тижні розкладу" className="mb-3 flex flex-wrap items-center gap-2">{week.previous && <Link href={`/parent/studio?tab=week&week=${week.previous}`} className={chip}>← Тиждень з {weekLabel(week.previous)}</Link>}<Link href="/parent/studio?tab=week" className={chip}>Найближчий тиждень</Link>{week.next && <Link href={`/parent/studio?tab=week&week=${week.next}`} className={chip}>Тиждень з {weekLabel(week.next)} →</Link>}</nav>
      <h2 className="mb-1 text-2xl font-bold">Тиждень з {weekLabel(week.monday)}</h2>
      <p className="mb-5 max-w-3xl text-sm text-p-muted">Познач уроки, які треба підготувати, допиши побажання й запусти чергу. Для кожного уроку ШІ сам візьме тему й ДЗ зі щоденника та підручник предмета, зробить повноцінний урок на 20–30 хвилин з розбором ДЗ і презентацію. Можна запустити ввечері: зранку уроки чекатимуть на перегляд.</p>
      <WeekPrep key={week.monday} days={days} />
    </div>;
  }
  const q = String(filters.q ?? "").slice(0, 120); const subject = String(filters.subject ?? "");
  const [catalog, formDrafts] = await Promise.all([
    studioCatalog(familyId, { q, subject, page: Number(filters.page) || 0 }),
    listStudioFormDrafts(familyId).catch(() => null),
  ]);
  const unlaunched = (formDrafts ?? []).filter(draft => !draft.projectId
    && (!q || `${draft.values.title} ${draft.values.idea}`.toLocaleLowerCase("uk-UA").includes(q.toLocaleLowerCase("uk-UA")))
    && (!subject || (subject === "standalone" ? !draft.values.subjectId : draft.values.subjectId === subject)));

  const groups = new Map<string, { name: string; items: typeof catalog.items }>();
  for (const item of catalog.items) { const key = item.subjectId || "standalone"; const group = groups.get(key) ?? { name: item.subjectName || (item.subjectId ? "Предмет" : "Самостійні курси й уроки"), items: [] }; group.items.push(item); groups.set(key, group); }
  const pageHref = (page: number) => `/parent/studio?${new URLSearchParams({ q, subject, page: String(page) })}`;
  return <div className="mx-auto max-w-6xl"><PageTitle action={<Link href="/parent/studio/new" className={parentButton}>Створити урок або курс</Link>}>Майстерня ШІ</PageTitle>{tabs}<StudioWorkQueue /><p className="mb-5 max-w-3xl text-sm leading-relaxed text-p-muted">Матеріали згруповані за предметами. Відкрий редактор, попроси ШІ покращити урок або зміни доступ дитини прямо тут.</p>
    <form method="get" className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-p-line bg-p-surface p-4"><label className="min-w-0 basis-full text-sm font-bold sm:basis-0 sm:flex-1">Пошук по всьому каталогу<input name="q" defaultValue={q} maxLength={120} placeholder="Назва уроку або курсу" className={`${parentInput} mt-2`} /></label><label className="min-w-0 basis-full text-sm font-bold sm:basis-0 sm:flex-1">Предмет<select name="subject" defaultValue={subject} className={`${parentInput} mt-2`}><option value="">Усі предмети й курси</option><option value="standalone">Самостійні курси й уроки</option>{catalog.subjects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="submit" className={parentButton}>Знайти</button><Link href="/parent/studio" className="inline-flex min-h-11 items-center px-2 text-sm font-bold text-p-primary">Скинути</Link></form>
    {formDrafts === null && <p role="status" className="mb-4 text-sm text-p-muted">Не вдалося завантажити збережене заповнення форм. Онови сторінку, щоб перевірити чернетки до підготовки.</p>}
    {unlaunched.length > 0 && <section className="mb-8" aria-label="Чернетки до запуску підготовки"><h2 className="mb-2 text-xl font-bold">Заповнення до підготовки</h2><p className="mb-3 text-sm text-p-muted">Ці форми збережено окремо від проєктів ШІ. Підготовка почнеться лише після явного запуску.</p><ul className="grid gap-4 sm:grid-cols-2">{unlaunched.map(draft => <li key={draft.id} className="min-w-0 space-y-3 rounded-2xl border border-p-line bg-p-surface p-5"><p className="text-xs font-semibold text-p-muted">Чернетка — не запущено</p><h3 className="break-words text-lg font-bold">{draft.values.title || "Без назви"}</h3>{draft.values.idea && <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-p-muted">{draft.values.idea.slice(0, 300)}</p>}<Link href={`/parent/studio/new?draft=${draft.id}`} className="inline-flex min-h-11 items-center font-bold text-p-primary">Продовжити заповнення →</Link></li>)}</ul></section>}
    {[...groups.entries()].map(([key, group]) => <section key={key} className="mb-8"><h2 className="mb-3 text-xl font-bold">{group.name}</h2><ul className="grid gap-4 sm:grid-cols-2">{group.items.map(item => <li key={item.id} className="min-w-0 space-y-3 rounded-2xl border border-p-line bg-p-surface p-5"><p className="text-xs font-semibold text-p-muted">{studioStateLabels[item.state]}{item.published ? ` · ${item.visible ? "доступ увімкнено" : "доступ вимкнено"}` : " · чернетка"}</p><h3 className="break-words text-lg font-bold">{item.title}</h3><p className="text-sm text-p-muted">Уроків: {item.lessonCount} · враховано ${item.spentUsd.toFixed(3)}</p><div className="flex flex-wrap gap-3"><Link href={`/parent/studio/${item.id}`} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Відкрити</Link>{["ready", "needs_changes", "published", "withdrawn"].includes(item.state) && <Link href={`/parent/studio/${item.id}?edit=1`} className="inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold">Редагувати</Link>}{item.published && <StudioAccessButton id={item.id} revision={item.revision} visible={item.visible} disabled={studioActive(item.state)} />}</div></li>)}</ul></section>)}
    {!catalog.items.length && <section className="rounded-2xl border border-dashed border-p-line bg-p-surface p-7"><h2 className="text-xl font-bold">{q || subject ? "Матеріалів за цим пошуком немає" : "Чого хочемо навчитися?"}</h2><p className="mt-3 text-sm text-p-muted">{q || subject ? "Зміни назву або фільтр предмета." : "Підготуй окремий урок або курс з ідеї, книги чи матеріалів. Підручник необов’язковий."}</p></section>}
    <nav aria-label="Сторінки каталогу" className="mt-6 flex flex-wrap items-center gap-4">{catalog.page > 0 && <Link href={pageHref(catalog.page - 1)} className="inline-flex min-h-11 items-center font-bold text-p-primary">← Попередня сторінка</Link>}<span className="text-sm text-p-muted">Сторінка {catalog.page + 1} · до 50 матеріалів</span>{catalog.hasMore && <Link href={pageHref(catalog.page + 1)} className="inline-flex min-h-11 items-center font-bold text-p-primary">Наступна сторінка →</Link>}</nav>
  </div>;
}
