import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { isUploadsFolderConfigured } from "@/server/drive/service";
import { listSubjects } from "@/server/books/queries";
import { listStudioDeckVideos } from "@/server/decks/store";
import { remakeDeckVideo } from "@/app/actions/narrated-decks";
import { DeckUpload } from "@/components/decks/DeckUpload";
import { PageTitle, parentButton, parentInput } from "@/app/parent/ui";

export const maxDuration = 300;
const link = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";
const statuses = { all: "Усі уроки", ready: "Готові MP4", pending: "Без готового MP4" } as const;

export default async function PresentationsPage({ searchParams }: { searchParams: Promise<{ q?: string; subject?: string; filter?: string }> }) {
  const { familyId } = await requireParentAccess();
  const input = await searchParams;
  const filter = input.filter === "ready" || input.filter === "pending" ? input.filter : "all";
  const q = typeof input.q === "string" ? input.q.trim().slice(0, 120) : "";
  const subject = typeof input.subject === "string" ? input.subject : "";
  const [subjects, enabled, decks] = await Promise.all([listSubjects(familyId), isUploadsFolderConfigured(familyId), listStudioDeckVideos(familyId)]);
  const search = q.toLocaleLowerCase("uk-UA");
  const visible = decks.filter(deck => (!subject || deck.subjectId === subject)
    && deck.title.toLocaleLowerCase("uk-UA").includes(search)
    && (filter === "all" || (filter === "ready" ? deck.video === "ready" && deck.state === "ready" : deck.video !== "ready" || deck.state !== "ready")));
  const names = new Map(subjects.map(item => [item.id, item.name]));
  const groups = new Map<string, typeof decks>();
  for (const deck of visible) {
    const group = groups.get(deck.subjectId) ?? [];
    group.push(deck);
    groups.set(deck.subjectId, group);
  }
  return <main className="mx-auto max-w-6xl space-y-5">
    <Link href="/parent/studio">← Майстерня ШІ</Link>
    <PageTitle action={<Link className={link} href="/parent/videos">Завантажені відео</Link>}>Відеоуроки й презентації</PageTitle>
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
    {[...groups].map(([id, group]) => <section key={id} className="space-y-2">
      <h2 className="text-lg font-bold">{names.get(id) ?? "Інші матеріали"}</h2>
      <ul className="grid gap-3 lg:grid-cols-2">{group.map(deck => {
        const route = `/parent/studio/presentations/${deck.id}`;
        const mp4 = `/api/presentations/${deck.id}/lesson.mp4?preview=1`;
        const ready = deck.state === "ready";
        const videoReady = ready && deck.video === "ready";
        const status = videoReady ? "MP4 готовий" : !ready ? deck.state === "error" ? "Підготовка зупинилась" : "Готуємо презентацію"
          : deck.video === "pending" ? `Збираємо MP4${Number(deck.rendered) > 0 ? ` · зібрано слайдів: ${deck.rendered}` : ""}`
            : deck.video === "error" ? "Збірку MP4 зупинено" : "Презентація озвучена · MP4 ще немає";
        return <li key={deck.id} className="space-y-2 rounded-2xl border border-p-line bg-p-surface p-4">
          <p className="text-xs font-bold text-p-muted">{status}</p>
          <h3 className="break-words font-bold">{deck.title}</h3>
          <div className="flex flex-wrap gap-2">
            {videoReady && <><a className={parentButton} href={mp4 + "&play=1"}>Переглянути MP4</a><a className={link} href={mp4}>Завантажити MP4</a></>}
            <Link className={link} href={route} prefetch={false}>{videoReady ? "Презентація" : "Відкрити урок"}</Link>
            {ready && !videoReady && deck.video !== "pending" && <form action={remakeDeckVideo.bind(null, deck.id)}><button className={parentButton}>{deck.video === "error" ? "Повторити збірку MP4" : "Зібрати MP4"}</button></form>}
          </div>
        </li>;
      })}</ul>
    </section>)}
    {!visible.length && <p className="rounded-xl border border-p-line p-4">За цими фільтрами уроків немає.</p>}
    <details className="rounded-xl border border-p-line p-4"><summary className="cursor-pointer font-bold">Створити презентацію з готового уроку</summary>
      <div className="mt-3">{enabled ? <DeckUpload subjects={subjects} generate /> : <Link href="/parent/settings">Підключити Google Drive</Link>}</div>
    </details>
    <details className="rounded-xl border border-p-line p-4"><summary className="cursor-pointer font-bold">Додати PowerPoint для озвучення</summary>
      <div className="mt-3">{enabled ? <DeckUpload subjects={subjects} /> : <Link href="/parent/settings">Підключити Google Drive</Link>}</div>
    </details>
  </main>;
}
