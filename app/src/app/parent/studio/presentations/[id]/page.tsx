import Link from "next/link";
import { CourseLanguageBadge } from "@/components/parent/course-studio/CourseLanguage";
import { notFound } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { getDeck } from "@/server/decks/store";
import { reconcileDeck } from "@/server/decks/recovery";
import { DeckProgress } from "@/components/decks/DeckProgress";
import { DeckPlayer } from "@/components/decks/DeckPlayer";
import { ModuleRemark } from "@/components/parent/course-studio/ModuleRemark";
import { DeckShortPanel } from "@/components/decks/DeckShortPanel";
import { deckLessonOptions } from "@/server/decks/placement";
import { changeDeckPlacement, publishDeck, redrawDeckIllustrations, remakeDeckVideo, remakeDeckWithTeam, remarkWorkingDeck, reformatDeck, retryDeck, revoiceDeck, stopDeck, uploadDeckToYouTube } from "@/app/actions/narrated-decks";
import { getYouTubeSettings } from "@/server/youtube/settings";
import { REVIEW_CRITERIA, REVIEW_LABELS } from "@/lib/deck-team";
import { deckProgressView } from "@/lib/deck-progress";
import { deckImageEstimateUsd } from "@/server/decks/visuals";
import { loadIllustrationFailures } from "@/server/decks/illustration-failures";
import { parentButton, parentInput } from "@/app/parent/ui";
import { ElevenLabsQuota } from "@/components/parent/ElevenLabsQuota";
import { voiceLabel } from "@/lib/elevenlabs-voice";
import { elevenLabsVoiceId, listElevenLabsVoices } from "@/server/ai/providers/elevenlabs";
import { defaultNarrationVoice } from "@/server/voice-settings";
import { returnLabel, safeReturnTo, withReturnTo } from "@/lib/return-to";
import { isAdultDeck, isNewsDeck } from "@/lib/narrated-deck";
export const maxDuration = 300;
export default async function ParentDeckPage({ params, searchParams }: { params: Promise<{id: string}>; searchParams?: Promise<{ from?: string }> }) {
  const { familyId } = await requireParentAccess();
  const { id } = await params;
  const from = safeReturnTo((await searchParams)?.from);
  const saved = await getDeck(familyId, id);
  if (!saved) notFound();
  let deck = saved;
  let queueUnavailable = false;
  try { deck = await reconcileDeck(familyId, id, saved); }
  catch { queueUnavailable = true; }
  const retryMinutes = deck.retry ? Math.max(0, Math.ceil((Date.parse(deck.retry.at) - Date.now()) / 60000)) : 0;
  const plan = deck.generated?.plan;
  const illustrated = plan?.slides.filter(slide => slide.visual?.kind === "ai" || slide.visual?.kind === "photo" || slide.visual?.kind === "map" || slide.visual?.kind === "diagram" || slide.visual?.kind === "example" || slide.visual?.kind === "screen").length ?? 0;
  const redrawCost = plan ? deckImageEstimateUsd(plan.slides.length) : 0;
  const failures = deck.state === "ready" && plan && illustrated < plan.slides.length ? await loadIllustrationFailures(familyId, id) : [];
  const team = deck.generated?.team;
  const options = deck.state === "processing" ? [] : await deckLessonOptions(familyId, deck.subjectId);
  const voices = deck.state === "ready" ? await listElevenLabsVoices() : [];
  const youtube = deck.state === "ready" ? await getYouTubeSettings(familyId).catch(() => null) : null;
  const yt = deck.youtube;
  // D-203: an adult course module is never published to the child nor put on the children's channel.
  const adult = isAdultDeck(deck);
  // D-239: an adult module's Short goes to @AI-TUTOR-EDU.
  const adultYoutube = adult && deck.state === "ready" ? await getYouTubeSettings(familyId, "adult").catch(() => null) : null;
  const lessonVoice = deck.voiceId ?? elevenLabsVoiceId(await defaultNarrationVoice(familyId).catch(() => undefined));
  return <main className="mx-auto max-w-5xl space-y-5"><Link href={from ?? "/parent/studio/presentations"} className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">{from ? returnLabel(from) : "← Відео й презентації"}</Link>{adult && <p><CourseLanguageBadge language={deck.generated?.course?.language} /></p>}<h1 className="text-2xl font-bold">{deck.title}</h1>
    {deck.generated?.pptxReady && <a className="underline" href={`/api/presentations/${id}/lesson.pptx?preview=1`}>Завантажити PowerPoint</a>}
    {deck.state === "ready" && <section aria-label="Відео з презентації" className="space-y-2">
      {deck.video?.state === "ready" ? <p><a className={`${parentButton} inline-flex items-center`} href={`/api/presentations/${id}/lesson.mp4?preview=1`}>Завантажити відео MP4</a> <Link className="underline" prefetch={false} href={withReturnTo(`/parent/studio/presentations/${id}/watch`, withReturnTo(`/parent/studio/presentations/${id}`, from))}>Переглянути MP4</Link>{deck.video.bytes ? <span className="ml-3 text-sm">{Math.max(1, Math.round(deck.video.bytes / 1048576))} МБ</span> : null}</p>
        : deck.video?.state === "error" ? <><p role="alert">Відео не вдалося зробити. {deck.video.error}</p><form action={remakeDeckVideo.bind(null, id)}><button className={parentButton}>Спробувати ще раз</button></form></>
        : <form action={remakeDeckVideo.bind(null, id)}>
            <button className={parentButton}>{deck.video?.state === "pending" ? "Відновити збірку MP4" : "Зібрати MP4"}</button>
          </form>}
      {deck.video?.state === "ready" && adult && !deck.generated?.course?.news && <p className="text-sm">Модуль курсу для дорослих: на дитячий канал не викладається. Викладання на канал дорослих курсів @AI-TUTOR-EDU — наступний етап.</p>}
      {deck.video?.state === "ready" && !adult && <div aria-label="YouTube" className="space-y-1">
        {yt?.state === "pending" ? <p role="status">Урок викладається на YouTube у фоні. Сторінку можна закрити.{yt.error ? ` ${yt.error}` : ""}</p>
          : yt?.state === "ready" && yt.videoId && yt.videoAt === deck.video.at ? <p>На YouTube: <a className="underline" href={`https://www.youtube.com/watch?v=${yt.videoId}`} target="_blank" rel="noreferrer">дивитися урок</a>{yt.privacy === "unlisted" ? " (за посиланням)" : yt.privacy === "private" ? " (приватне)" : ""}</p>
          : yt?.state === "error" ? <p role="alert">{yt.error}</p>
          : yt?.state === "held" ? <div role="alert" className="space-y-1">
              <p className="font-bold">Незалежний рецензент не пропустив цей урок на YouTube. Дитині урок доступний як і раніше.</p>
              {yt.quality?.summary && <p>{yt.quality.summary}</p>}
              {!!yt.quality?.reasons?.length && <ul className="list-disc pl-5 text-sm">{yt.quality.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
              <p className="text-sm">Можна переробити урок з цими зауваженнями або викласти як є.</p>
            </div> : null}
        {yt?.quality?.verdict === "publish" && yt.quality.videoAt === deck.video.at && <p className="text-sm">Перевірку якості пройдено: {yt.quality.summary}</p>}
        {yt?.state === "ready" && yt.quality?.verdict === "hold" && yt.quality.videoAt === deck.video.at && <div role="status" className="space-y-1 text-sm">
          <p className="font-bold">Урок викладено (він опублікований дитині), але рецензент мав зауваження:</p>
          {yt.quality.summary && <p>{yt.quality.summary}</p>}
          {!!yt.quality.reasons?.length && <ul className="list-disc pl-5">{yt.quality.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
        </div>}
        {youtube && yt?.state !== "pending" && !(yt?.state === "ready" && yt.videoAt === deck.video.at) && <form action={uploadDeckToYouTube.bind(null, id)}><button className={parentButton}>{yt?.state === "error" ? "Спробувати викласти ще раз" : yt?.state === "held" ? "Викласти на YouTube все одно" : yt?.videoId ? "Викласти нову версію на YouTube" : "Викласти на YouTube"}</button></form>}
        {!youtube && <p className="text-sm">Щоб уроки самі з’являлися на YouTube, підключіть канал у <Link className="underline" href="/parent/settings#youtube">Налаштуваннях</Link>.</p>}
      </div>}
      {deck.video?.state === "ready" && !deck.digest && !isNewsDeck(deck) && <DeckShortPanel id={id} short={deck.short} youtubeConnected={adult ? !!adultYoutube : !!youtube} />}
    </section>}
    {queueUnavailable && <p role="status">Не вдалося перевірити чергу. Показано останній збережений стан презентації.</p>}
    {adult ? <p>{deck.generated?.course?.news ? "Щотижневий випуск новин ШІ для каналу AI-TUTOR EDU. Дитина його не бачить; на канал іде сам після фінальної перевірки фактів." : "Модуль курсу для дорослих. Дитина його не бачить."}</p> : deck.state === "processing" ? <p>{deck.topicId ? "Додатковий матеріал вибраного уроку" : "Додатковий матеріал предмета"}</p> :
      <form action={changeDeckPlacement.bind(null, id)} className="flex flex-wrap items-end gap-3"><label>Урок (необов’язково)<select className={parentInput} name="topicId" defaultValue={deck.topicId ?? ""}><option value="">Додатковий матеріал предмета</option>{options.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label><button className={parentButton}>Зберегти прив’язку</button></form>}
    {deck.state === "processing" && deck.retry && <p role="status">{deck.retry.reason} {retryMinutes ? `Автоматична спроба приблизно через ${retryMinutes} хв.` : "Повтор заплановано. Сторінку можна закрити, підготовка продовжується у фоновій черзі."}</p>}
    {deck.state === "processing" && deck.retry && <form action={retryDeck.bind(null, id)}><button className={parentButton}>Спробувати зараз</button></form>}
    {(deck.state === "processing" || (deck.state === "ready" && deck.video?.state === "pending")) &&
      <DeckProgress progress={deckProgressView(deck)} waiting={deck.state === "processing" && !!deck.retry} />}
    {deck.state === "processing" && <form action={stopDeck.bind(null, id)} className="space-y-1">
      <p className="text-sm">{deck.generated?.layoutOnly ? "Зараз урок лише перескладається зі збереженого тексту." : "Якщо урок переробляється, після зупинки повернеться його попередня готова версія. Нічого нового за зупинку не платиться."}</p>
      <button className={parentButton}>Зупинити підготовку</button>
    </form>}
    {deck.state === "processing" && deck.generated?.course && !deck.generated.layoutOnly && <ModuleRemark action={remarkWorkingDeck.bind(null, id)} notes={deck.generated.revisionNotes} />}
    {deck.state === "error" && <><p role="alert">Підготовка зупинилась. {deck.error}</p><form action={retryDeck.bind(null, id)}><button className={parentButton}>Продовжити зі збереженого слайда</button></form></>}
    {deck.state === "ready" && <><p>{deck.published ? (deck.topicId ? "Опубліковано як додатковий матеріал уроку." : "Опубліковано в додаткових матеріалах предмета.") : "Готово до попереднього перегляду."}</p>{!adult && <form action={publishDeck.bind(null, id, !deck.published)}><button className={parentButton}>{deck.published ? "Приховати від дитини" : "Опублікувати дитині"}</button></form>}<DeckPlayer id={id} version={deck.revision} scripts={deck.slides.map(s => s.narration)} preview />
      {deck.voice === "openai" && <p role="alert" className="font-bold">Цей урок озвучив запасний голос: у ElevenLabs лишалось {Math.round((deck.voiceNote?.left ?? 0) / 1000)} тис. символів, а уроку потрібно {Math.round((deck.voiceNote?.needed ?? 0) / 1000)} тис. Після поповнення ElevenLabs натисніть «Переозвучити» нижче, і урок отримає голос ElevenLabs.</p>}
      <form action={revoiceDeck.bind(null, id)} className="space-y-1"><p className="text-sm">Переозвучити тим самим текстом голосом ElevenLabs (якщо символів не вистачить — запасним голосом Gemini). Слайди й ілюстрації лишаться, відео збереться заново. Приблизно {Math.ceil(deck.slides.reduce((n, s) => n + s.narration.length, 0) / 1000)} тис. символів із місячного ліміту голосу.</p>
        <ElevenLabsQuota />
        {voices.length > 0 && <label className="block text-sm">Голос уроку <select name="voiceId" className={parentInput} defaultValue={lessonVoice}>{voices.map(v => <option key={v.id} value={v.id}>{voiceLabel(v)}</option>)}</select></label>}
        <button className={parentButton}>Переозвучити</button></form>
      {team?.research && !("skipped" in team.research) && <details className="text-sm"><summary className="cursor-pointer font-semibold">Дослідження перед уроком{team.research.web ? ` · ${team.research.sources.length} джерел з інтернету` : " · без інтернету"}</summary><p className="mt-1">{team.research.summary}</p>{team.research.must.length > 0 && <p className="mt-1"><b>Обов’язково:</b> {team.research.must.join("; ")}</p>}{team.research.methods.length > 0 && <p className="mt-1"><b>Методики:</b> {team.research.methods.map(m => m.name).join("; ")}</p>}{team.research.corrections.length > 0 && <p className="mt-1"><b>Виправлені помилки:</b> {team.research.corrections.map(c => `${c.claim} → ${c.correct}`).join("; ")}</p>}{team.research.sources.length > 0 && <ul className="mt-1 list-disc pl-5">{team.research.sources.slice(0, 12).map(src => <li key={src.url}><a href={src.url} target="_blank" rel="noreferrer" className="underline break-all">{src.title || src.url}</a></li>)}</ul>}</details>}
      {!!team?.rounds?.length && <p className="text-sm">Перевірка якості: {team.rounds.map(r => `раунд ${r.round} — ${r.verdict === "ok" ? "без зауважень" : `${r.fixes} правок відправлено редактору`}`).join(" · ")}</p>}
      {!!team?.forAlex?.length && <section aria-label="Варто глянути" className="rounded-xl border border-p-danger p-3 text-sm"><p className="font-semibold">Варто глянути: остання перевірка ще мала серйозні зауваження. Редактор їх виправив, але рецензент цього вже не перевіряв</p><ul className="list-disc pl-5">{team.forAlex.slice(0, 6).map((f, i) => <li key={i}>Слайд {f.slide}: {f.problem}</li>)}</ul></section>}
      {team?.review && <section aria-label="Як команда готувала урок" className="space-y-1 text-sm"><p className="font-semibold">Рецензія команди ШІ{team.edited ? " (зауваження виправлено редактором)" : ""}</p><p>{team.review.summary}</p><p>{REVIEW_CRITERIA.map(key => `${REVIEW_LABELS[key]} ${team.review!.scores[key]}/5`).join(" · ")}</p>{team.models && <p className="opacity-70">Моделі: {Object.entries(team.models).map(([role, model]) => `${role} — ${model}`).join(", ")}</p>}</section>}
      {plan && <form action={reformatDeck.bind(null, id)} className="space-y-2">
        {deck.generated?.layoutChecked && <p className="text-sm font-semibold">Текстові поля перевірено під час складання презентації.</p>}
        <p className="text-sm">Зібрати презентацію заново в новому яскравому дизайні зі збереженим текстом, ілюстраціями та озвученням. Безкоштовно; відео збирається заново.</p>
        <button className={parentButton}>Оновити вигляд</button>
      </form>}
      {plan && <form action={redrawDeckIllustrations.bind(null, id)} className="space-y-1"><p className="text-sm">Ілюстрації за темою: {illustrated} із {plan.slides.length} слайдів. Можна намалювати їх заново: сценарій і озвучка лишаться, оплачуються лише нові картинки{redrawCost ? ` (приблизно ${"$" + redrawCost.toFixed(2)})` : ""}.</p>{failures.length > 0 && <div role="status" className="text-sm"><p>Чому частина слайдів без ілюстрацій:</p><ul className="list-disc pl-5">{failures.map(f => <li key={`${f.provider}-${f.model}-${f.code}`}>{f.provider} / {f.model}: {f.code ? `HTTP ${f.code}, ` : ""}{f.reason} ({f.count})</li>)}</ul></div>}<button className={parentButton}>Перемалювати ілюстрації</button></form>}
    </>}
    {deck.state !== "processing" && deck.generated && <form action={remakeDeckWithTeam.bind(null, id)} className="space-y-2">
        <label className="block text-sm font-bold">Зауваження до перероблення
          <textarea className={`${parentInput} mt-1 w-full`} name="remarks" rows={3} maxLength={3000} placeholder="Наприклад, на слайді 7 заголовок завеликий. На слайді 12 поясни схему простіше." />
        </label>
        {deck.generated.revisionNotes && <details className="text-sm"><summary className="cursor-pointer">Попередні зауваження</summary><p className="whitespace-pre-wrap break-words">{deck.generated.revisionNotes}</p></details>}
        <p className="text-sm">Команда врахує зауваження під час підготовки нового сценарію, ілюстрацій та озвучення. Генерація використовує бюджет сім’ї.</p>
        <p className="text-sm">Передумали під час підготовки? Кнопка «Зупинити підготовку» поверне цю версію уроку.</p>
        <button className={parentButton}>Переробити командою ШІ</button>
      </form>}
  </main>;
}
