import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import { getFamilyTimezone, forFamily } from "@/server/db/family-scope";
import { listSubjects } from "@/server/books/queries";
import { listStudioDeckVideos } from "@/server/decks/store";
import { channelLessons } from "@/server/youtube/agent";
import { currentGrade, getYouTubeSettings } from "@/server/youtube/settings";
import { dailyUploads } from "@/lib/youtube-pacing";
import { uploadDeckToYouTube } from "@/app/actions/narrated-decks";
import { YouTubePanel } from "@/components/parent/YouTubePanel";
import { ChannelIntroPanel } from "@/components/parent/ChannelIntroPanel";
import { AdultChannelPanel } from "@/components/parent/AdultChannelPanel";
import { NewsPanel } from "@/components/parent/NewsPanel";
import { listNewsIssues, readNewsSettings } from "@/server/news/store";
import { reelVideoLinks } from "@/server/news/reel-links";
import { ADULT_CHANNEL_ID } from "@/lib/adult-channel";
import { dropWrongAdultChannel } from "@/server/youtube/adult-channel";
import { createServiceClient } from "@/server/supabase/clients";
import { PendingButton } from "@/components/parent/PendingButton";
import { playlistsByGrade, youtubeStudioLists, type StudioVideo } from "@/lib/youtube-studio";
import { listDeckShorts } from "@/server/youtube/short-store";
import { adultDeckIds } from "@/server/studio/adult-decks";
import { shortList } from "@/lib/youtube-short";
import { ShortsList } from "@/components/parent/ShortsList";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { GROWTH_PATH } from "@/lib/youtube-growth/view";
import { PageTitle, Panel, parentButton } from "../ui";

export const maxDuration = 300;
const watch = (id: string) => `https://youtu.be/${id}`;
const playlist = (id: string) => `https://www.youtube.com/playlist?list=${id}`;
const RECENT = 12;

/**
 * D-169 «Майстерня YouTube»: everything about the channel on one screen — what needs attention,
 * the upload queue, playlists by grade, recent videos and the channel options (moved from Settings).
 * The channel keeper (D-150) still does the work by itself; this screen shows it.
 */
export default async function YouTubeStudioPage({ searchParams }: { searchParams: Promise<{ youtube?: string; youtube_error?: string }> }) {
  const { familyId, via } = await requireParentAccess();
  const scope = forFamily(familyId);
  // D-232a: an adult connection to the wrong channel is undone and dropped before the page shows it.
  const droppedWrong = await dropWrongAdultChannel(familyId).catch(() => false);
  const [query, settings, adult, timeZone] = await Promise.all([searchParams, getYouTubeSettings(familyId).catch(() => null), getYouTubeSettings(familyId, "adult").catch(() => null), getFamilyTimezone(scope)]);
  const [news, newsIssues] = await Promise.all([readNewsSettings(familyId).catch(() => ({ enabled: false, at: "", autoPublish: false })), listNewsIssues(familyId, 6).catch(() => [])]);
  const newsVideos = await reelVideoLinks(newsIssues);
  const [grade, lessons, videos, subjects] = await Promise.all([
    settings ? currentGrade(familyId).catch(() => null) : null,
    settings ? channelLessons(familyId).catch(() => null) : null,
    listStudioDeckVideos(familyId).catch(() => [] as StudioVideo[]),
    listSubjects(familyId).catch(() => []),
  ]);
  const names = new Map(subjects.map(s => [s.id, s.name]));
  // D-241: the Shorts of both channels.
  const shorts = shortList(await adultDeckIds(familyId).then(ids => listDeckShorts(familyId, ids)).catch(() => []));
  // D-176: a short-lived link to watch the uploaded brand intro on this page.
  const introUrl = settings?.intro ? await createServiceClient().storage.from("video_lessons").createSignedUrl(settings.intro.path, 3600)
    .then(r => r.data?.signedUrl ?? null, () => null) : null;
  const lists = youtubeStudioLists(videos);
  const playlists = settings ? playlistsByGrade(settings.playlists, id => names.get(id)) : [];
  // Newest first (decks come ordered by creation), lessons and «Від автора» together.
  const recent = videos.filter(v => v.youtube === "ready" && v.youtubeVideo && (v.digestTitle || v.state === "ready")).slice(0, RECENT);
  const link = settings?.channelHandle ? `https://www.youtube.com/${settings.channelHandle}` : null;
  const subject = (v: StudioVideo) => names.get(v.subjectId);
  const date = (iso: string) => new Intl.DateTimeFormat("uk-UA", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  const panel = via === "account" ? <YouTubePanel
    channel={settings ? { title: settings.channelTitle, handle: settings.channelHandle, auto: settings.auto, privacy: settings.privacy, daily: dailyUploads(settings.dailyUploads), grade,
      connectedAt: new Intl.DateTimeFormat("uk-UA", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(settings.connectedAt)) } : null}
    connected={query.youtube === "connected"} error={query.youtube_error ?? null} lessons={lessons}
    upkeep={settings?.upkeep ? { ...settings.upkeep, when: date(settings.upkeep.at) } : null} />
    : <p className="text-sm">Підключити й налаштувати канал можна лише увійшовши своїм Google-акаунтом (не з режиму тата на планшеті).</p>;
  // D-228: the adult courses channel, its own connection.
  const adultPanel = <Panel title="Канал дорослих курсів"><AdultChannelPanel canConnect={via === "account"} connected={query.youtube === "connected_adult"} wrongChannel={droppedWrong || query.youtube_error === "wrong_adult_channel"}
    setup={adult?.setup ? { at: new Intl.DateTimeFormat("uk-UA", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(adult.setup.at)), error: adult.setup.error } : null}
    channel={adult ? { title: adult.channelTitle, handle: adult.channelHandle, courses: Object.keys(adult.courses ?? {}).length,
      connectedAt: new Intl.DateTimeFormat("uk-UA", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(adult.connectedAt)) } : null} /></Panel>;
  // D-237: the weekly AI news issue on the adult channel.
  const newsPanel = <Panel title="Новини ШІ щотижня (AI-TUTOR EDU)"><NewsPanel enabled={news.enabled} autoPublish={news.autoPublish === true} issues={newsIssues} videos={newsVideos} channelReady={adult?.channelId === ADULT_CHANNEL_ID} when={date} /></Panel>;

  const growth = GROWTH_FLAGS.ui && <Link href={GROWTH_PATH} className="mb-5 inline-flex min-h-11 items-center rounded-xl border border-p-line bg-p-surface px-4 text-sm font-bold text-p-primary">Аналітика та розвиток →</Link>;

  if (!settings) return <div className="mx-auto max-w-5xl">
    <PageTitle>Майстерня YouTube</PageTitle>
    {growth}
    <p className="mb-5 max-w-3xl text-sm leading-relaxed text-p-muted">Підключи канал один раз — далі готові уроки самі з’являються на YouTube з назвою за темою, описом, розділами, обкладинкою й у плейлисті предмета та класу. Щоночі ШІ-рецензент перевіряє уроки, а доглядач наводить порядок на каналі.</p>
    <Panel title="Канал">{panel}</Panel>
    <div className="mt-6">{adultPanel}</div>
    <div className="mt-6">{newsPanel}</div>
    {(shorts.onChannel.length + shorts.coming.length + shorts.problems.length) > 0 && <div className="mt-6"><ShortsList list={shorts} /></div>}
  </div>;

  return <div className="mx-auto max-w-6xl">
    <PageTitle action={link ? <a href={link} target="_blank" rel="noreferrer" className="text-sm font-bold text-p-primary">Відкрити канал ↗</a> : undefined}>Майстерня YouTube</PageTitle>
    <p className="-mt-2 mb-5 max-w-3xl text-sm leading-relaxed text-p-muted">Канал працює сам: опублікований дитині урок тієї ж ночі йде на YouTube після перевірки рецензентом. Тут видно, що вже на каналі, що в черзі і де потрібне твоє рішення.</p>
    {growth}

    <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
      {([["На каналі", lessons?.onChannel ?? lists.onChannel.length], ["У черзі", lists.queue.length], ["Потребують уваги", lists.attention.length], ["Шортси на каналі", shorts.onChannel.length], ["Відео «Від автора»", lists.author.length]] as const).map(([label, value]) =>
        <div key={label} className="rounded-2xl border border-p-line bg-p-surface p-4"><dt className="text-xs font-bold text-p-muted">{label}</dt><dd className="mt-1 text-2xl font-bold">{value}</dd></div>)}
    </dl>

    {lists.attention.length > 0 && <section className="mb-8" aria-label="Потребують уваги">
      <h2 className="mb-1 text-xl font-bold">Потребують уваги</h2>
      <p className="mb-3 text-sm text-p-muted">Подивись урок за посиланням. Якщо все гаразд — натисни «Викласти»: урок піде на канал без повторної перевірки.</p>
      <ul className="grid gap-3 md:grid-cols-2">{lists.attention.map(v => <li key={v.id} className="flex flex-col gap-2 rounded-2xl border border-p-danger bg-p-surface p-4">
        <span className="text-xs font-bold text-p-muted">{subject(v) ?? "Урок"}</span>
        <Link href={`/parent/studio/presentations/${v.id}`} className="font-bold text-p-primary">{v.title}</Link>
        <p className="text-sm">{v.why}</p>
        {v.canRetry && <form action={uploadDeckToYouTube.bind(null, v.id)}><PendingButton className={parentButton} pending="Ставлю в чергу…">Викласти</PendingButton></form>}
      </li>)}</ul>
    </section>}

    <section className="mb-8" aria-label="Черга">
      <h2 className="mb-1 text-xl font-bold">Черга на викладання</h2>
      {lists.queue.length ? <ul className="divide-y divide-p-line rounded-2xl border border-p-line bg-p-surface">{lists.queue.map(v => <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        <Link href={`/parent/studio/presentations/${v.id}`} className="font-bold">{v.title}</Link>
        <span className="text-p-muted">{subject(v) ? `${subject(v)} · ` : ""}{v.youtube === "pending" ? "перевіряється або викладається" : v.video === "ready" ? "чекає нічного викладання" : "готується відео"}</span>
      </li>)}</ul> : <p className="text-sm text-p-muted">Черга порожня: усі опубліковані уроки вже на каналі.</p>}
    </section>

    <section className="mb-8" aria-label="Плейлисти">
      <h2 className="mb-1 text-xl font-bold">Плейлисти</h2>
      <p className="mb-3 text-sm text-p-muted">Доглядач сам створює плейлист для кожного предмета й класу. Новий навчальний рік — нові плейлисти.</p>
      <div className="grid gap-4 md:grid-cols-2">
        {playlists.map(group => <div key={group.grade} className="rounded-2xl border border-p-line bg-p-surface p-4">
          <h3 className="mb-2 font-bold">{group.grade ? `${group.grade} клас` : "Без класу"}</h3>
          <ul className="space-y-1 text-sm">{group.items.map(p => <li key={p.id}><a href={playlist(p.id)} target="_blank" rel="noreferrer" className="text-p-primary">{p.title} ↗</a></li>)}</ul>
        </div>)}
        {(settings.author?.playlistId || settings.startHere?.playlistId) && <div className="rounded-2xl border border-p-line bg-p-surface p-4">
          <h3 className="mb-2 font-bold">Для всього каналу</h3>
          <ul className="space-y-1 text-sm">
            {settings.startHere?.playlistId && <li><a href={playlist(settings.startHere.playlistId)} target="_blank" rel="noreferrer" className="text-p-primary">Почни тут: найкращі уроки ↗</a></li>}
            {settings.author?.playlistId && <li><a href={playlist(settings.author.playlistId)} target="_blank" rel="noreferrer" className="text-p-primary">Від автора ↗</a></li>}
          </ul>
        </div>}
      </div>
      {!playlists.length && <p className="text-sm text-p-muted">Плейлисти з’являться після першої нічної перевірки каналу.</p>}
    </section>

    <section className="mb-8" aria-label="Останні відео">
      <h2 className="mb-3 text-xl font-bold">Останні відео на каналі</h2>
      {recent.length ? <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{recent.map(v => <li key={v.id} className="flex flex-col gap-1 rounded-2xl border border-p-line bg-p-surface p-4 text-sm">
        <span className="text-xs font-bold text-p-muted">{v.digestTitle ? "Від автора" : subject(v) ?? "Урок"}</span>
        <a href={watch(v.youtubeVideo!)} target="_blank" rel="noreferrer" className="font-bold text-p-primary">{v.digestTitle || v.title} ↗</a>
      </li>)}</ul> : <p className="text-sm text-p-muted">На каналі ще немає уроків із застосунку.</p>}
    </section>

    <ShortsList list={shorts} />

    <div className="mb-6"><Panel title="Заставка каналу">
      <ChannelIntroPanel intro={settings.intro ? { url: introUrl, name: settings.intro.name, when: date(settings.intro.at) } : null} />
    </Panel></div>
    <Panel title="Канал і налаштування">{panel}</Panel>
    <div className="mt-6">{adultPanel}</div>
    <div className="mt-6">{newsPanel}</div>
  </div>;
}
