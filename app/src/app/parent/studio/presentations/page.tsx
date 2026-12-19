import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { isUploadsFolderConfigured } from "@/server/drive/service";
import { listSubjects } from "@/server/books/queries";
import { listStudioDeckVideos } from "@/server/decks/store";
import { publishDecks, remakeDeckVideo, universalizeDecks, uploadDeckToYouTube } from "@/app/actions/narrated-decks";
import { hasSchoolLabels } from "@/lib/universal-lesson";
import { DeckUpload } from "@/components/decks/DeckUpload";
import { parentButton, parentInput } from "@/app/parent/ui";
import { StudioNav } from "@/components/parent/studio/StudioNav";
import { withReturnTo } from "@/lib/return-to";
import { adultDeckIds } from "@/server/studio/adult-decks";

export const maxDuration = 300;
const link = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";
const statuses = { all: "Усі уроки", unpublished: "Чекають публікації", ready: "Готові MP4", pending: "Без готового MP4", youtube: "YouTube: потрібна увага" } as const;
type Filter = keyof typeof statuses;
const isFilter = (value: unknown): value is Filter => typeof value === "string" && value in statuses;

export default async function PresentationsPage({ searchParams }: { searchParams: Promise<{ q?: string; subject?: string; filter?: string }> }) {
  const { familyId } = await requireParentAccess();
  const input = await searchParams;
  const filter: Filter = isFilter(input.filter) ? input.filter : "all";
  const q = typeof input.q === "string" ? input.q.trim().slice(0, 120) : "";
  const subject = typeof input.subject === "string" ? input.subject : "";
  const [subjects, enabled, decks, adultIds] = await Promise.all([listSubjects(familyId), isUploadsFolderConfigured(familyId), listStudioDeckVideos(familyId).then(rows => rows.filter(row => !row.digestTitle)),
    adultDeckIds(familyId).catch(() => new Set<string>())]);
  // D-241: modules of adult courses never go to the child; they go to @AI-TUTOR-EDU from the course page.
  const adult = (deck: (typeof decks)[number]) => adultIds.has(deck.id);
  const search = q.toLocaleLowerCase("uk-UA");
  const isPublished = (deck: (typeof decks)[number]) => deck.published === true || deck.published === "true";
  const staleOnYouTube = (deck: (typeof decks)[number]) => deck.youtube === "ready" && !!deck.youtubeVideoAt && !!deck.videoAt && deck.youtubeVideoAt !== deck.videoAt;
  const matches: Record<Filter, (deck: (typeof decks)[number]) => boolean> = {
    all: () => true,
    unpublished: deck => deck.state === "ready" && !isPublished(deck) && !adult(deck),
    ready: deck => deck.video === "ready" && deck.state === "ready",
    pending: deck => deck.video !== "ready" || deck.state !== "ready",
    youtube: deck => deck.youtube === "held" || deck.youtube === "error" || staleOnYouTube(deck),
  };
  const visible = decks.filter(deck => (!subject || deck.subjectId === subject)
    && deck.title.toLocaleLowerCase("uk-UA").includes(search) && matches[filter](deck));
  const publishable = visible.filter(matches.unpublished);
  // D-173: lessons are universal; titles with "Урок N", § or pages (or file names) get cleaned in one go.
  const labelled = decks.filter(deck => deck.state === "ready" && (hasSchoolLabels(deck.title) || deck.title.includes("_"))).length;
  const names = new Map(subjects.map(item => [item.id, item.name]));
  const here = `/parent/studio/presentations?${new URLSearchParams({ q, subject, filter })}`;
  const groups = new Map<string, typeof decks>();
  for (const deck of visible) {
    const group = groups.get(deck.subjectId) ?? [];
    group.push(deck);
    groups.set(deck.subjectId, group);
  }
  return <main className="mx-auto max-w-6xl space-y-5">
    <div><StudioNav active="presentations" from={here} /></div>
    <p className="-mt-3 text-sm"><Link className="font-bold text-p-primary" href="/parent/videos">Завантажені власні відео — у Бібліотеці →</Link></p>
    <nav aria-label="Готовність відеоуроку" className="flex flex-wrap gap-2">
      {Object.entries(statuses).map(([key, label]) => <Link key={key} className={`${link} ${filter === key ? "border-p-primary text-p-primary" : ""}`}
        aria-current={filter === key ? "page" : undefined} href={`?${new URLSearchParams({ q, subject, filter: key })}`}>{label}</Link>)}
    </nav>
    <form className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="filter" value={filter} />
      <label className="min-w-44 flex-1 text-sm font-bold">Пошук за назвою<input className={`${parentInput} mt-1 w-full`} name="q" maxLength={120} defaultValue={q} /></label>
      <label className="flex-1 text-sm font-bold">Предмет<select className={`${parentInput} mt-1 w-full`} name="subject" defaultValue={subject}>
        <option value="">Усі предмети</option>{subjects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <button type="submit" className={parentButton}>Знайти</button>
    </form>
    {labelled > 0 && <form action={universalizeDecks} className="flex flex-wrap items-center gap-3 rounded-2xl border border-p-line bg-p-surface p-3">
      <p className="max-w-3xl text-sm">Уроків із номером уроку, параграфа чи сторінки в назві: {labelled}. На YouTube їх дивляться в будь-якому порядку, тож ці позначки краще прибрати. Майже безкоштовно: слайди перескладуться, заново озвучиться лише титульний слайд (кілька десятків символів голосу), відео на YouTube заміниться новим. За одне натискання — два уроки, щоб не перевантажити базу.</p>
      <button className={parentButton}>Прибрати номери з уроків</button>
    </form>}
    <p className="max-w-3xl text-sm text-p-muted">Кожна картка показує, чи бачить урок дитина і що з ним на YouTube. Позначте готові уроки й опублікуйте їх дитині однією кнопкою внизу. Опубліковані уроки самі йдуть на канал, якщо його підключено.</p>
    {[...groups].map(([id, group]) => <section key={id} className="space-y-2">
      <h2 className="text-lg font-bold">{names.get(id) ?? "Інші матеріали"}</h2>
      <ul className="grid gap-3 lg:grid-cols-2">{group.map(deck => {
        const route = withReturnTo(`/parent/studio/presentations/${deck.id}`, here);
        const mp4 = `/api/presentations/${deck.id}/lesson.mp4?preview=1`;
        const ready = deck.state === "ready";
        const videoReady = ready && deck.video === "ready";
        const status = videoReady ? "MP4 готовий" : !ready ? deck.state === "error" ? "Підготовка зупинилась" : "Готуємо презентацію"
          : deck.video === "pending" ? `Збираємо MP4${Number(deck.rendered) > 0 ? ` · зібрано слайдів: ${deck.rendered}` : ""}`
            : deck.video === "error" ? "Збірку MP4 зупинено" : "Презентація озвучена · MP4 ще немає";
        const published = isPublished(deck);
        const canPublish = matches.unpublished(deck);
        const youtubeLink = deck.youtubeVideo ? `https://youtu.be/${deck.youtubeVideo}` : null;
        const tube = deck.youtube === "ready" ? staleOnYouTube(deck) ? "На каналі стара версія, нова ще не викладена" : "На YouTube"
          : deck.youtube === "pending" ? deck.youtubeError || "Викладаємо на YouTube…" : deck.youtube === "held" ? "Рецензент затримав урок: причини на сторінці уроку"
            : deck.youtube === "error" ? deck.youtubeError || "Не вдалося викласти на YouTube" : published ? "На YouTube ще немає"
              : adult(deck) && ready ? "На YouTube ще немає: «Викласти курс на YouTube» на сторінці курсу" : null;
        return <li key={deck.id} className={`space-y-2 rounded-2xl border bg-p-surface p-4 ${canPublish ? "border-p-primary" : "border-p-line"}`}>
          <p className="text-xs font-bold text-p-muted">{status}</p>
          {canPublish ? <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" form="bulk-publish" name="ids" value={deck.id} className="mt-1 h-5 w-5 shrink-0" /><span className="break-words font-bold">{deck.title}</span></label>
            : <h3 className="break-words font-bold">{deck.title}</h3>}
          <ul className="space-y-0.5 text-sm">
            {ready && <li>{adult(deck) ? "Курс для дорослих: дитина його не бачить" : published ? "✓ Дитина бачить урок" : "Дитина ще не бачить урок"}</li>}
            {tube && <li>{youtubeLink && deck.youtube === "ready" ? <a className="font-bold text-p-primary" href={youtubeLink} target="_blank" rel="noreferrer">{tube} ↗</a> : tube}</li>}
          </ul>
          <div className="flex flex-wrap gap-2">
            {videoReady && <><Link className={parentButton} href={withReturnTo(`/parent/studio/presentations/${deck.id}/watch`, here)} prefetch={false}>Переглянути MP4</Link><a className={link} href={mp4}>Завантажити MP4</a></>}
            <Link className={link} href={route} prefetch={false}>{videoReady ? "Презентація" : "Відкрити урок"}</Link>
            {ready && !videoReady && deck.video !== "pending" && <form action={remakeDeckVideo.bind(null, deck.id)}><button className={parentButton}>{deck.video === "error" ? "Повторити збірку MP4" : "Зібрати MP4"}</button></form>}
            {videoReady && (staleOnYouTube(deck) || deck.youtube === "error") && <form action={uploadDeckToYouTube.bind(null, deck.id)}><button className={parentButton}>{deck.youtube === "error" ? "Викласти ще раз" : "Замінити відео на YouTube"}</button></form>}
          </div>
        </li>;
      })}</ul>
    </section>)}
    {!visible.length && <p className="rounded-xl border border-p-line p-4">За цими фільтрами уроків немає.</p>}
    {publishable.length > 0 && <form id="bulk-publish" action={publishDecks} className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-p-line bg-p-surface p-3 shadow-lg">
      <p className="text-sm">Готові, але не опубліковані: {publishable.length}. Позначте потрібні вище.</p>
      <button className={parentButton}>Опублікувати дитині вибрані</button>
    </form>}
    <details className="rounded-xl border border-p-line p-4"><summary className="cursor-pointer font-bold">Створити презентацію з готового уроку</summary>
      <div className="mt-3">{enabled ? <DeckUpload subjects={subjects} generate /> : <Link href="/parent/settings">Підключити Google Drive</Link>}</div>
    </details>
    <details className="rounded-xl border border-p-line p-4"><summary className="cursor-pointer font-bold">Додати PowerPoint для озвучення</summary>
      <div className="mt-3">{enabled ? <DeckUpload subjects={subjects} /> : <Link href="/parent/settings">Підключити Google Drive</Link>}</div>
    </details>
  </main>;
}
