import { StudioWorkQueue } from "@/components/parent/studio/StudioWorkQueue";
import { StudioImports } from "@/components/parent/studio/StudioImports";
import Link from "next/link";
import { Fragment } from "react";
import { redirect } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { studioCatalog } from "@/server/studio/catalog";
import { listStudioFormDrafts } from "@/server/studio/drafts";
import { StudioCatalogCard } from "@/components/parent/studio/StudioCatalogCard";
import { parentInput, parentButton } from "../ui";
import { voiceActor } from "@/server/voice/service";
import { listSchoolEntries, readSchoolConnection } from "@/server/eschool/store";
import { isCalendarDate } from "@/lib/school-day";
import { schoolWeek, weekMonday } from "@/lib/school-week";
import { schoolToday } from "@/lib/eschool";
import { listPrepQueues } from "@/server/studio/prep-queue";
import { weekPrepDays } from "@/server/studio/week-prep";
import { WeekPrep } from "@/components/parent/studio/WeekPrep";
import { AutoPrepPanel } from "@/components/parent/studio/AutoPrepPanel";
import { preparedProjects, prepOverview } from "@/server/studio/auto-prep";
import { ElevenLabsQuota } from "@/components/parent/ElevenLabsQuota";
import { PrepQueueList } from "@/components/parent/studio/PrepQueueList";
import { StudioNav } from "@/components/parent/studio/StudioNav";
import { StudioDashboardView } from "@/components/parent/studio/StudioDashboardView";
import { readStudioDashboard } from "@/server/studio/dashboard";
import { weekReturnTo, withReturnTo } from "@/lib/return-to";
import { entrySubjectId, schoolSubjects } from "@/server/studio/week-prep";
import { subjectAhead } from "@/server/studio/subject-ahead";
import { subjectBaseMaterials } from "@/server/studio/prep-queue";
import { SubjectAhead } from "@/components/parent/studio/SubjectAhead";
export const maxDuration = 300;
export default async function StudioPage({ searchParams }: { searchParams: Promise<{ section?: string; q?: string; subject?: string; page?: string; tab?: string; date?: string; week?: string }> }) {
  const { familyId } = await requireParentAccess(); const filters = await searchParams;
  // D-189: «Школа на завтра» duplicated the week plan; its old links open the week of that day.
  if (filters.tab === "school") redirect(weekReturnTo(isCalendarDate(filters.date) ? weekMonday(filters.date) : null, isCalendarDate(filters.date) ? filters.date : null));
  const importTab = filters.tab === "course" || filters.tab === "video" || filters.tab === "book" || filters.tab === "materials" ? filters.tab : null;
  const imports = !!importTab;
  const activeTab = imports ? "imports" : filters.tab === "week" ? "week" : filters.tab === "ahead" ? "ahead" : filters.tab === "catalog" ? "catalog" : "overview";
  if (imports) return <div className="mx-auto max-w-6xl"><StudioNav active="imports" from={`/parent/studio?tab=${filters.tab}`} /><StudioImports familyId={familyId} tab={importTab!} /></div>;
  if (activeTab === "overview") {
    const [dashboard, queues, autoPrep] = await Promise.all([readStudioDashboard(familyId), listPrepQueues(familyId, 1).catch(() => []), prepOverview(familyId).catch(() => null)]);
    return <div className="mx-auto max-w-6xl"><StudioNav active="overview" from="/parent/studio" /><StudioWorkQueue />
      <StudioDashboardView section={filters.section} page={Number(filters.page)} dashboard={dashboard} queue={queues[0] ?? null} budget={autoPrep ? { monthlyUsd: autoPrep.monthlyUsd, spent: autoPrep.spent, reserved: autoPrep.reserved } : null} />
    </div>;
  }
  if (activeTab === "ahead") {
    const { child } = await voiceActor(familyId);
    const [subjects, autoPrep, records, books] = await Promise.all([schoolSubjects(familyId), prepOverview(familyId).catch(() => null), listSchoolEntries(familyId, child.id), subjectBaseMaterials(familyId)]);
    const main = new Set((autoPrep?.subjects ?? []).filter(subject => subject.on).map(subject => subject.id));
    // Alex 2026-12-15: the main subjects first; others only for an interesting or hard topic.
    const ordered = [...subjects].sort((a, b) => Number(main.has(b.id)) - Number(main.has(a.id)) || a.name.localeCompare(b.name, "uk"));
    const subject = ordered.find(item => item.id === filters.subject) ?? ordered[0] ?? null;
    const plan = subject ? await subjectAhead(familyId, subject, records.entries, schoolToday(), view => entrySubjectId(view.entry, subjects)) : null;
    const chip = "inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-bold";
    const label = (work: NonNullable<NonNullable<typeof plan>["topics"][number]["work"]>) => work.state === "done" ? `Уже є ${work.kind === "deck" ? "презентація" : "урок"}` : work.state === "stuck" ? "Зупинилась" : "Готується";
    return <div className="mx-auto max-w-6xl"><StudioNav active="ahead" from={`/parent/studio?tab=ahead${subject ? `&subject=${subject.id}` : ""}`} />
      <h2 className="mb-1 text-2xl font-bold">Наперед за підручником</h2>
      <p className="mb-3 max-w-3xl text-sm text-p-muted">Вибери предмет: видно, які теми вже підготовлені й до якої дійшла школа. Познач наступні теми (наприклад, 5–10) і запусти: кожна стане розширеним уроком з озвученою презентацією. Спочатку нічого не позначено, а підготовлені теми повторно не запускаються.</p>
      <nav aria-label="Предмети" className="mb-4 flex flex-wrap gap-2">{ordered.map((item, index) => <Fragment key={item.id}>
        {index > 0 && main.has(ordered[index - 1]!.id) && !main.has(item.id) && <span className="basis-full text-xs font-bold text-p-muted">Інші предмети — коли тема цікава або складна</span>}
        <Link href={`/parent/studio?tab=ahead&subject=${item.id}`} aria-current={item.id === subject?.id ? "page" : undefined} className={`${chip} ${item.id === subject?.id ? "border-p-primary bg-p-primary text-white" : main.has(item.id) ? "border-p-primary" : "border-p-line"}`}>{item.name}</Link>
      </Fragment>)}</nav>
      {autoPrep && <AutoPrepPanel view={autoPrep} />}
      {subject && plan ? <SubjectAhead key={subject.id} budget={autoPrep ? { left: autoPrep.left, estimateUsd: autoPrep.estimateUsd } : null} view={{
        subject, book: books.get(subject.id) ?? null, next: plan.next, lastPrepared: plan.lastPrepared?.title ?? null,
        lastSchool: plan.lastSchool?.school ? { title: plan.lastSchool.title, date: plan.lastSchool.school } : null,
        topics: plan.topics.map((topic, index) => ({ id: topic.id, number: index + 1, title: topic.title, href: topic.href, school: topic.school,
          work: topic.work ? { id: topic.work.id, href: topic.work.href, label: label(topic.work), done: topic.work.state === "done", stuck: topic.work.state === "stuck" } : null })),
        works: plan.works.filter(work => work.state === "done").map(work => ({ id: work.id, title: `${work.kind === "deck" ? "Презентація" : "Урок"}: ${work.title}`.slice(0, 160) })),
      }} /> : <p className="text-sm text-p-muted">Шкільних предметів ще немає.</p>}
    </div>;
  }
  if (activeTab === "week") {
    const { child } = await voiceActor(familyId);
    const [records, { connection }, queues, autoPrep, prepared] = await Promise.all([
      listSchoolEntries(familyId, child.id), readSchoolConnection(familyId, child.id), listPrepQueues(familyId).catch(() => []),
      prepOverview(familyId).catch(() => null), preparedProjects(familyId).catch(() => new Map<string, string>()),
    ]);
    const week = schoolWeek(records.entries, filters.week);
    const suggestSubjects = new Set((autoPrep?.subjects ?? []).filter(subject => subject.on).map(subject => subject.id));
    const days = await weekPrepDays(familyId, records.entries, week, { suggestSubjects, prepared });
    const synced = connection?.lastSync ? new Date(connection.lastSync) : null;
    // Teachers add topics and homework daily: an import from before today may miss them.
    const stale = !synced || schoolToday(synced) < schoolToday();
    const weekLabel = (monday: string) => new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${monday}T00:00:00Z`));
    const chip = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";
    return <div className="mx-auto max-w-6xl"><StudioNav active="week" from={weekReturnTo(week.monday)} />
      <nav aria-label="Тижні розкладу" className="mb-3 flex flex-wrap items-center gap-2">{week.previous && <Link href={`/parent/studio?tab=week&week=${week.previous}`} className={chip}>← Тиждень з {weekLabel(week.previous)}</Link>}<Link href="/parent/studio?tab=week" className={chip}>Найближчий тиждень</Link>{week.next && <Link href={`/parent/studio?tab=week&week=${week.next}`} className={chip}>Тиждень з {weekLabel(week.next)} →</Link>}</nav>
      <h2 className="mb-1 text-2xl font-bold">Тиждень з {weekLabel(week.monday)}</h2>
      <p className="mb-3 max-w-3xl text-sm text-p-muted">Познач галочками лише ті уроки, які треба підготувати: окремо, цілим днем, предметом або всі основні предмети одразу. Спочатку нічого не позначено, а вже підготовлені теми позначені й не вибираються повторно. Без кнопки «Підготувати» внизу нічого не створюється.</p>
      <p role={stale ? "status" : undefined} className={`mb-4 max-w-3xl text-sm ${stale ? "font-bold" : "text-p-muted"}`}>{synced ? `Розклад і ДЗ імпортовано ${new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kiev" }).format(synced)}.` : "Розклад ще не імпортовано."}{stale && " Учителі додають теми й ДЗ щодня, тож нових записів тут може не бути. "}{stale && <Link href="/parent/school" className="text-p-primary">Оновити імпорт у «Школі» →</Link>}</p>
      {autoPrep && <AutoPrepPanel view={autoPrep} />}
      <ElevenLabsQuota compact />
      <WeekPrep key={week.monday} monday={week.monday} days={days} budget={autoPrep ? { left: autoPrep.left, estimateUsd: autoPrep.estimateUsd } : null} />
      <PrepQueueList queues={queues} from={weekReturnTo(week.monday)} />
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
  for (const topic of catalog.items) { const item = topic.primary; const key = item.subjectId || "standalone"; const group = groups.get(key) ?? { name: item.subjectName || (item.subjectId ? "Предмет" : "Окремі уроки й курси"), items: [] }; group.items.push(topic); groups.set(key, group); }
  const pageHref = (page: number) => `/parent/studio?${new URLSearchParams({ tab: "catalog", q, subject, page: String(page) })}`;
  const here = pageHref(catalog.page);
  return <div className="mx-auto max-w-6xl"><StudioNav active="catalog" from={here} /><StudioWorkQueue />
    <form method="get" className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-p-line bg-p-surface p-4"><input type="hidden" name="tab" value="catalog" /><label className="min-w-0 basis-full text-sm font-bold sm:basis-0 sm:flex-1">Пошук уроку<input name="q" defaultValue={q} maxLength={120} placeholder="Назва уроку або курсу" className={`${parentInput} mt-2`} /></label><label className="min-w-0 basis-full text-sm font-bold sm:basis-0 sm:flex-1">Предмет<select name="subject" defaultValue={subject} className={`${parentInput} mt-2`}><option value="">Усі предмети й курси</option><option value="standalone">Окремі уроки й курси</option>{catalog.subjects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="submit" className={parentButton}>Знайти</button>{(q || subject) && <Link href="/parent/studio?tab=catalog" className="inline-flex min-h-11 items-center px-2 text-sm font-bold text-p-primary">Скинути</Link>}</form>
    {formDrafts === null && <p role="status" className="mb-4 text-sm text-p-muted">Не вдалося завантажити збережені чернетки. Онови сторінку.</p>}
    {unlaunched.length > 0 && <section className="mb-8" aria-label="Чернетки, ще не запущені"><h2 className="mb-2 text-xl font-bold">Чернетки, ще не запущені</h2><p className="mb-3 text-sm text-p-muted">Підготовка почнеться лише після кнопки запуску у формі.</p><ul className="grid gap-4 sm:grid-cols-2">{unlaunched.map(draft => <li key={draft.id} className="min-w-0 space-y-3 rounded-2xl border border-p-line bg-p-surface p-5"><p className="text-xs font-semibold text-p-muted">Чернетка — не запущено</p><h3 className="break-words text-lg font-bold">{draft.values.title || "Без назви"}</h3>{draft.values.idea && <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-p-muted">{draft.values.idea.slice(0, 300)}</p>}<Link href={withReturnTo(`/parent/studio/new?draft=${draft.id}`, here)} className="inline-flex min-h-11 items-center font-bold text-p-primary">Продовжити заповнення →</Link></li>)}</ul></section>}
    {[...groups.entries()].map(([key, group]) => <section key={key} className="mb-8">
      <h2 className="mb-3 text-xl font-bold">{group.name}</h2>
      <ul className="grid gap-4 sm:grid-cols-2">{group.items.map(topic => <StudioCatalogCard key={topic.key} topic={topic} timeZone={catalog.timeZone} from={here} />)}</ul>
    </section>)}
    {!catalog.items.length && <section className="rounded-2xl border border-dashed border-p-line bg-p-surface p-7"><h2 className="text-xl font-bold">{q || subject ? "Уроків за цим пошуком немає" : "Чого хочемо навчитися?"}</h2><p className="mt-3 text-sm text-p-muted">{q || subject ? "Зміни назву або предмет." : "Підготуй окремий урок або курс з ідеї, книги чи матеріалів. Підручник необов’язковий."}</p></section>}
    {(catalog.page > 0 || catalog.hasMore) && <nav aria-label="Сторінки каталогу" className="mt-6 flex flex-wrap items-center gap-4">{catalog.page > 0 && <Link href={pageHref(catalog.page - 1)} className="inline-flex min-h-11 items-center font-bold text-p-primary">← Попередня сторінка</Link>}<span className="text-sm text-p-muted">Сторінка {catalog.page + 1}</span>{catalog.hasMore && <Link href={pageHref(catalog.page + 1)} className="inline-flex min-h-11 items-center font-bold text-p-primary">Наступна сторінка →</Link>}</nav>}
  </div>;
}
