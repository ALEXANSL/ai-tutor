import Link from "next/link";
import { notFound } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";
import { listSeries, readSeries, resumeStaleWork } from "@/server/scenarios/service";
import { kickSeriesWork } from "@/server/scenarios/kick";
import { qualitySettings } from "@/server/quality/rules";
import { analyzeSeriesAction, updateBriefAction, bulkWriteAction, clearWorkAction, stopWorkAction, extendSeriesAction, episodeVideoAction, approveEpisodeUploadAction, planSeriesAction, updateEpisodeAction, updateSeriesAction, writeEpisodeAction } from "@/app/actions/scenarios";
import { AutoRefresh } from "@/components/parent/scenario-studio/AutoRefresh";
import { BulkWrite } from "@/components/parent/scenario-studio/BulkWrite";
import { SeriesFields } from "@/components/parent/scenario-studio/SeriesFields";
import { PendingButton } from "@/components/parent/PendingButton";
import { CopyButton } from "@/components/parent/scenario-studio/CopyButton";
import { BRIEF_SECTIONS, SCENARIO_BRIEF_ESTIMATE_USD, SCENARIO_AGES, SCENARIO_EPISODE_ESTIMATE_USD, SCENARIO_FORMATS, ageOf, formatOf, lengthTarget, minutesOf, SCENARIO_MAX_EPISODES, SCENARIO_MAX_EXTEND, SCENARIO_MAX_REWRITES, SCENARIO_OUTLINE_ESTIMATE_USD, formatWait, isConsistent, narrationOnly, pictoryScript, scenarioWorkActive, scenarioWorkSecondsLeft } from "@/lib/scenario-studio";
import { clockOf } from "@/lib/youtube-series";
import { EpisodeFileUpload } from "@/components/parent/scenario-studio/EpisodeFileUpload";
import { PICTORY_UPLOADS_ENABLED, seriesUploadView } from "@/server/youtube/series-upload";
import { PageTitle, parentButton, parentInput } from "../../ui";

export const maxDuration = 300;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ghost = "inline-flex min-h-11 items-center rounded-xl border border-p-line px-3 text-sm font-bold";

/** D-169: one series — its plan, the script of each episode (copy for Pictory) and the finished videos. */
export default async function SeriesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { familyId } = await requireParentAccess();
  const [{ id }, { error, saved }] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const series = await readSeries(familyId, id);
  if (!series) notFound();
  // A worker stopped by a deploy or timeout is resumed by simply opening the page.
  if (await resumeStaleWork(familyId, id, series).catch(() => false)) kickSeriesWork(familyId, id);
  // D-171b: pasted Pictory files go onto the YouTube channel by themselves; opening the page continues them.
  // D-171b: opening the page never uploads anything; each episode goes up only by its own button.
  const { upload, waiting } = seriesUploadView(series);
  const r = series.request;
  const work = series.work;
  const busy = scenarioWorkActive(work);
  const queued = new Set(busy ? work!.pending : []);
  const failed = new Map((work?.failed ?? []).map(f => [f.index, f.reason]));
  const same = isConsistent(r);
  const web = await qualitySettings(familyId).then(q => q.research).catch(() => false);
  const analyzeCost = web ? "з пошуком в інтернеті" : `≈ $${SCENARIO_BRIEF_ESTIMATE_USD.toFixed(2)}`;
  const others = (await listSeries(familyId).catch(() => [])).filter(row => row.id !== id).map(row => ({ id: row.id, title: row.series.request.title }));
  const continued = (r.continues ?? []).map(other => others.find(o => o.id === other)).filter((o): o is { id: string; title: string } => !!o);
  return <div className="mx-auto max-w-4xl">
    <Link href="/parent/scenario-studio" className="mb-3 inline-flex min-h-11 items-center text-sm font-bold text-p-primary">← Майстерня сценаріїв</Link>
    <PageTitle>{r.title}</PageTitle>
    <p className="-mt-2 mb-2 text-sm text-p-muted">{SCENARIO_FORMATS[formatOf(r)].title} · {SCENARIO_AGES[ageOf(r)]} · {r.episodes} серій по {lengthTarget(r).label} · {same ? "однаковий стиль серій" : "кожна серія своя"} · витрачено ${series.spentUsd.toFixed(3)}</p>
    {continued.length > 0 && <p className="mb-2 text-sm">Продовження: {continued.map((o, i) => <span key={o.id}>{i > 0 && ", "}<Link href={`/parent/scenario-studio/${o.id}`} className="font-bold text-p-primary">«{o.title}»</Link></span>)}</p>}
    <p className="mb-2 max-w-3xl whitespace-pre-wrap text-sm">{r.idea}</p>
    {r.notes && <p className="mb-2 max-w-3xl whitespace-pre-wrap text-sm"><b>Побажання:</b> {r.notes}</p>}
    {error && <p role="alert" className="mb-4 rounded-xl border border-p-danger p-4 text-sm">{error}</p>}
    {saved && <p role="status" className="mb-4 rounded-xl border border-p-line p-4 text-sm">Завдання збережено. ШІ врахує зміни в наступному плані й сценаріях.</p>}
    {work && <section id="work" role="status" className={`mb-5 scroll-mt-4 rounded-2xl border p-4 text-sm ${busy ? "border-p-primary bg-p-surface" : "border-p-line bg-p-surface"}`}>
      {(busy || waiting) && <AutoRefresh />}
      {busy ? <>
        <p className="font-bold">⏳ {work.analyze ? "ШІ аналізує запит і перевіряє факти" : work.plan ? "ШІ складає план серій" : work.extend ? `ШІ придумує ${work.extend.count} нових серій` : `ШІ пише сценарії: готово ${work.done} з ${work.total}`}. Залишилось {formatWait(scenarioWorkSecondsLeft(work))}.</p>
        {!work.plan && <div className="mt-2 h-2 overflow-hidden rounded-full bg-p-bg"><div className="h-full bg-p-primary" style={{ width: `${Math.round(100 * work.done / Math.max(1, work.total))}%` }} /></div>}
        <p className="mt-2 text-p-muted">Працює на сервері — сторінку можна закрити й повернутися пізніше. Готові сценарії з’являються тут самі. ШІ сам перевіряє кожен сценарій і виправляє до {SCENARIO_MAX_REWRITES} разів.</p>
        <form action={stopWorkAction.bind(null, id)} className="mt-2"><PendingButton className={ghost} pending="Зупиняю…" hint={null}>⏹ Зупинити (написане лишиться, далі можна «Написати наново» біля серії)</PendingButton></form>
      </> : <>
        <p className="font-bold">{work.failed.length ? `Готово ${work.done} з ${work.total || 1}. Не вийшло: ${work.failed.length}.` : `Готово: ${work.done}.`}</p>
        {work.failed.map(f => <p key={f.index} className="mt-1">{f.index === -3 ? "Аналіз запиту" : f.index === -2 ? "Нові серії" : f.index < 0 ? "План серій" : `Серія ${f.index + 1}`}: {f.reason} Можна запустити ще раз — за невдалу спробу гроші не списуються двічі.</p>)}
        <form action={clearWorkAction.bind(null, id)} className="mt-2"><PendingButton className={ghost} pending="…" hint={null}>Зрозуміло, сховати</PendingButton></form>
      </>}
    </section>}
    {/* Alex 2026-12-08: the brief and wishes stay editable before and after the plan; editing is free. */}
    <details open={!series.episodes.length && !saved} className="mb-5 rounded-2xl border border-p-line bg-p-surface p-4">
      <summary className="min-h-8 cursor-pointer text-sm font-bold">✏️ Змінити завдання й побажання</summary>
      <form action={updateSeriesAction.bind(null, id)} className="mt-4 space-y-5">
        <SeriesFields value={r} others={others} />
        {series.episodes.length > 0 && <p className="text-xs text-p-muted">Готові сценарії не зміняться. Щоб змінилися назви й кількість серій, після збереження натисни «Скласти план наново»; щоб змінився сценарій — «Написати наново» біля серії.</p>}
        <PendingButton className={parentButton} pending="Зберігаю…" hint={null}>Зберегти зміни (безкоштовно)</PendingButton>
      </form>
    </details>

    {/* Alex 2026-12-08: first analyse the request (facts, must / nice / later), let Alex edit it, then plan from it. */}
    <section id="brief" className="mb-5 scroll-mt-4 rounded-2xl border border-p-line bg-p-surface p-5">
      <h2 className="text-lg font-bold">{series.episodes.length ? "Аналіз запиту" : "Крок 1. Аналіз запиту"}</h2>
      {!series.brief ? <>
        <p className="mt-1 text-sm text-p-muted">ШІ розбере твій запит: що зрозумів, які факти перевірені й звідки, що сумнівне й не піде в серію, що обов’язково, що бажано, а що краще відкласти. Ти зможеш усе виправити, і лише тоді складемо план. Працює у фоні.</p>
        {!busy && <form action={analyzeSeriesAction.bind(null, id)} className="mt-3"><PendingButton className={series.episodes.length ? ghost : parentButton} pending="Ставлю в чергу…" hint={null}>Проаналізувати запит ({analyzeCost})</PendingButton></form>}
      </> : <details open={!series.episodes.length} className="mt-1">
        <summary className="min-h-8 cursor-pointer text-sm font-bold text-p-primary">{series.brief.edited ? "Твій виправлений аналіз" : series.brief.web ? "Аналіз ШІ з пошуком в інтернеті" : "Аналіз ШІ"} — переглянути й змінити</summary>
        <form action={updateBriefAction.bind(null, id)} className="mt-3 space-y-4 text-sm">
          <label className="block font-bold">Як ШІ зрозумів запит<textarea name="summary" rows={3} maxLength={1500} defaultValue={series.brief.summary} className={`${parentInput} mt-1 py-2 font-normal`} /></label>
          {BRIEF_SECTIONS.map(([key, title, hint]) => <label key={key} className="block font-bold">{title}<span className="block text-xs font-normal text-p-muted">{hint} Один пункт — один рядок.</span>
            <textarea name={key} rows={Math.min(12, Math.max(3, series.brief![key].length + 1))} defaultValue={series.brief![key].join("\n")} className={`${parentInput} mt-1 py-2 font-normal`} /></label>)}
          <div className="flex flex-wrap gap-2">
            <PendingButton className={ghost} pending="Зберігаю…" hint={null}>Зберегти аналіз (безкоштовно)</PendingButton>
          </div>
        </form>
        {!busy && <form action={analyzeSeriesAction.bind(null, id)} className="mt-2"><PendingButton className="text-sm font-bold text-p-primary underline" pending="Ставлю в чергу…" hint={null}>Проаналізувати наново ({analyzeCost}; твої правки аналізу зникнуть)</PendingButton></form>}
      </details>}
    </section>

    {!series.episodes.length ? <section className="rounded-2xl border border-p-line bg-p-surface p-5">
      <h2 className="text-lg font-bold">Крок 2. План серій</h2>
      <p className="mt-1 text-sm text-p-muted">{series.brief ? "ШІ складе план за аналізом вище" : "Радимо спершу аналіз запиту (крок 1)"}: назви й зміст {r.episodes} серій{same ? " і «біблію» серії: диктора, тон і будову серії" : ""}. Працює у фоні — сторінку можна закрити.</p>
      {!busy && <form action={planSeriesAction.bind(null, id)} className="mt-3"><PendingButton className={series.brief ? parentButton : ghost} pending="Ставлю в чергу…" hint={null}>Скласти план серій (≈ ${SCENARIO_OUTLINE_ESTIMATE_USD.toFixed(2)})</PendingButton></form>}
    </section> : <>
      <details className="mb-5 rounded-2xl border border-p-line bg-p-surface p-4 text-sm"><summary className="min-h-8 cursor-pointer font-bold">{same ? "Стиль серії (однаковий для всіх серій)" : "План серії"}</summary>
        {same && series.look && <p className="mt-2 whitespace-pre-wrap"><b>Вигляд і персонажі</b> (додається до кожної сцени): {series.look}</p>}
        {same && series.style && <p className="mt-2 whitespace-pre-wrap"><b>Оповідач, тон і будова серії:</b> {series.style}</p>}
        {same && !series.style && <p className="mt-2 text-p-muted">Цей план складено до 8 грудня: спільні тут лише вигляд і персонажі. Щоб додати однакового оповідача, тон і будову серії — склади план наново.</p>}
        {!same && <p className="mt-2 text-p-muted">Однаковий стиль вимкнено: кожна серія пишеться у своїй подачі. Увімкнути можна в «Змінити завдання й побажання».</p>}
        {!busy && <form action={planSeriesAction.bind(null, id)} className="mt-3"><PendingButton className="text-sm font-bold text-p-primary underline" pending="Ставлю в чергу…" hint={null}>Скласти план наново (≈ ${SCENARIO_OUTLINE_ESTIMATE_USD.toFixed(2)}; сценарії серій зникнуть, посилання на відео лишаться)</PendingButton></form>}
      </details>
      {series.episodes.length > 1 && <div className="mb-5"><BulkWrite key={`${series.revision}`} action={bulkWriteAction.bind(null, id)} busy={busy} className={parentButton}
        rows={series.episodes.map((e, index) => ({ index, title: e.title, written: !!e.script, queued: queued.has(index) }))} /></div>}
      <ol className="space-y-4">{series.episodes.map((episode, index) => <li key={index} id={`e${index + 1}`} className="scroll-mt-4 rounded-2xl border border-p-line bg-p-surface p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="text-p-muted">Серія {index + 1}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-white ${upload(episode) === "done" ? "bg-p-success" : upload(episode) === "failed" ? "bg-p-danger" : upload(episode) === "waiting" || upload(episode) === "uploading" || queued.has(index) ? "bg-p-warn" : upload(episode) === "ready" || episode.script ? "bg-p-primary" : "bg-p-muted"}`}>{upload(episode) === "done" ? `▶ На YouTube${episode.youtube?.seconds ? ` · ${clockOf(episode.youtube.seconds)}` : ""}` : upload(episode) === "failed" ? "Не вдалося викласти на YouTube" : upload(episode) === "uploading" ? "⏳ Викладаю на YouTube…" : upload(episode) === "waiting" ? "⏳ У черзі на YouTube" : upload(episode) === "ready" ? "Відео додано" : queued.has(index) ? "⏳ ШІ пише сценарій" : episode.script ? "Сценарій готовий" : "Без сценарію"}</span>
          {failed.has(index) && !queued.has(index) && <span className="text-p-danger">Не вийшло: {failed.get(index)}</span>}
          {upload(episode) === "failed" && <span className="font-normal text-p-danger">{episode.youtube!.error}</span>}
        </div>
        <h2 className="mt-1 text-lg font-bold">{episode.title}</h2>
        <p className="mt-1 text-sm text-p-muted">{episode.logline}</p>
        {episode.note && <p className="mt-1 text-sm"><b>Зауваження:</b> {episode.note}</p>}
        {episode.script && <p className="mt-1 text-xs text-p-muted">Текст диктора ≈ {minutesOf(episode.script.scenes).toFixed(1)} хв (треба {lengthTarget(r).label}){episode.script.reviewing ? ` · 🔁 ШІ перевіряє й виправляє сам${episode.script.rewrites ? ` (виправлення ${episode.script.rewrites} з ${SCENARIO_MAX_REWRITES})` : ""}` : episode.script.check ? episode.script.check.ok ? ` · ✅ перевірено: відповідає побажанням, формату й фактам${episode.script.rewrites ? ` (після ${episode.script.rewrites} виправл.)` : ""}` : "" : " · написано до нової перевірки 8 грудня"}</p>}
        {episode.script?.check && !episode.script.check.ok && !episode.script.reviewing && <div className="mt-1 rounded-xl border border-p-warn p-3 text-sm"><b>{(episode.script.rewrites ?? 0) >= SCENARIO_MAX_REWRITES ? `ШІ виправляв сценарій ${SCENARIO_MAX_REWRITES} рази, але рецензент лишив зауваження` : "Перевірка знайшла зауваження"}</b> (можна додати своє зауваження й натиснути «Написати наново»):<ul className="mt-1 list-disc pl-5">{episode.script.check.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
        {episode.script?.tips?.length && !episode.script.reviewing ? <details className="mt-1 text-sm"><summary className="cursor-pointer text-p-muted">Поради рецензента (не обов’язково): {episode.script.tips.length}</summary><ul className="mt-1 list-disc pl-5 text-p-muted">{episode.script.tips.map((p, i) => <li key={i}>{p}</li>)}</ul></details> : null}
        <details className="mt-2 text-sm"><summary className="min-h-8 cursor-pointer font-bold text-p-primary">✏️ Змінити серію або додати зауваження</summary>
          <form action={updateEpisodeAction.bind(null, id, index)} className="mt-2 space-y-3">
            <label className="block font-bold">Назва<input name="title" required maxLength={180} defaultValue={episode.title} className={`${parentInput} mt-1`} /></label>
            <label className="block font-bold">Зміст серії<textarea name="logline" required maxLength={700} rows={3} defaultValue={episode.logline} className={`${parentInput} mt-1 py-2 font-normal`} /></label>
            <label className="block font-bold">Зауваження до сценарію<textarea data-mia-episode={index + 1} name="note" maxLength={2000} rows={3} defaultValue={episode.note ?? ""} placeholder="Наприклад: додай сцену, де Тріо вперше бачить море; коротше вступ." className={`${parentInput} mt-1 py-2 font-normal`} /></label>
            <p className="text-xs text-p-muted">Зберігається безкоштовно. ШІ врахує це, коли натиснеш «{episode.script ? "Написати наново" : "Написати сценарій"}».</p>
            <PendingButton className={ghost} pending="Зберігаю…" hint={null}>Зберегти</PendingButton>
          </form>
        </details>
        <div className="mt-3 flex flex-wrap gap-2">
          {episode.script && <CopyButton text={pictoryScript(series, episode, index)} label="📋 Скопіювати для Pictory" className={parentButton} />}
          {episode.script && <CopyButton text={narrationOnly(episode)} label="Лише текст диктора" className={ghost} />}
          {!queued.has(index) && !work?.plan && !work?.extend && <form action={writeEpisodeAction.bind(null, id, index)}><PendingButton className={episode.script ? ghost : parentButton} pending="Ставлю в чергу…" hint={null}>{episode.script ? "Написати наново" : "Написати сценарій"} (≈ ${SCENARIO_EPISODE_ESTIMATE_USD.toFixed(2)})</PendingButton></form>}
        </div>
        {episode.script && <details className="mt-3 text-sm"><summary className="min-h-8 cursor-pointer font-bold">Сцени ({episode.script.scenes.length})</summary>
          <ol className="mt-2 space-y-3">{episode.script.scenes.map((scene, i) => <li key={i} className="rounded-xl bg-p-bg p-3"><p className="font-bold">{i + 1}. {scene.title}</p><p className="mt-1 whitespace-pre-wrap">{scene.narration}</p><p className="mt-1 text-xs text-p-muted">Картинка: {scene.visualPrompt}</p></li>)}</ol>
        </details>}
        {upload(episode) !== "done" && upload(episode) !== "uploading" && <EpisodeFileUpload seriesId={id} index={index} file={episode.file ? { name: episode.file.name, size: episode.file.size } : null} />}
        <form action={episodeVideoAction.bind(null, id, index)} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm font-bold">Або посилання на відео (необов’язково: YouTube чи прямий файл MP4)<input name="url" type="url" defaultValue={episode.videoUrl ?? ""} placeholder="https://…" className={`${parentInput} mt-1`} /></label>
          <PendingButton className={ghost} pending="Зберігаю…" hint={null}>Зберегти</PendingButton>
          {episode.videoUrl && <a href={episode.videoUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-bold text-p-primary">Дивитися ↗</a>}
        </form>
        {PICTORY_UPLOADS_ENABLED && (upload(episode) === "ready" || upload(episode) === "failed" || upload(episode) === "waiting") && <form action={approveEpisodeUploadAction.bind(null, id, index)} className="mt-2">
          <PendingButton className={parentButton} pending="Викладаю…" hint={null}>{upload(episode) === "waiting" ? "▶ Викласти зараз" : "▶ Викласти цю серію на YouTube"}</PendingButton>
          <p className="mt-1 text-xs text-p-muted">{episode.file ? "Застосунок викладе завантажений файл на канал" : "Застосунок скачає файл за посиланням і викладе на канал"}, якщо тривалість схожа на готову серію (видимість — як у налаштуваннях YouTube-каналу). Лише цю серію.</p>
        </form>}
      </li>)}</ol>
      <section id="add" className="mt-5 scroll-mt-4 rounded-2xl border border-p-line bg-p-surface p-5">
        <h2 className="text-lg font-bold">➕ Додати серії</h2>
        {series.episodes.length >= SCENARIO_MAX_EPISODES ? <p className="mt-1 text-sm text-p-muted">У серії вже {SCENARIO_MAX_EPISODES} серій. Далі — новий сезон (кнопка нижче).</p>
        : work?.plan || work?.extend ? <p className="mt-1 text-sm text-p-muted">Зачекай, ШІ ще складає список серій.</p>
        : <form action={extendSeriesAction.bind(null, id)} className="mt-2 space-y-3 text-sm">
          <p className="text-p-muted">ШІ знає всі {series.episodes.length} серій і придумає нові після останньої — з тими самими персонажами й стилем. Наявні серії не зміняться.</p>
          <label className="block font-bold">Скільки серій додати<input name="count" type="number" min={1} max={Math.min(SCENARIO_MAX_EXTEND, SCENARIO_MAX_EPISODES - series.episodes.length)} defaultValue={Math.min(3, SCENARIO_MAX_EPISODES - series.episodes.length)} className={`${parentInput} mt-1 max-w-32`} /></label>
          <label className="block font-bold">Про що мають бути нові серії (необов’язково)<textarea name="wish" maxLength={2000} rows={3} placeholder="Наприклад: Тріо знаходить нового друга — птеродактиля; серія про перший дощ; фінал сезону з великим святом." className={`${parentInput} mt-1 py-2 font-normal`} /></label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" name="write" value="1" defaultChecked className="size-5" />Одразу написати й сценарії нових серій (≈ ${SCENARIO_EPISODE_ESTIMATE_USD.toFixed(2)} за кожну)</label>
          <PendingButton className={parentButton} pending="Ставлю в чергу…" hint={null}>Додати серії (≈ ${SCENARIO_OUTLINE_ESTIMATE_USD.toFixed(2)} за список)</PendingButton>
          <p className="text-xs text-p-muted">Працює у фоні — сторінку можна закрити.</p>
        </form>}
        <Link href={`/parent/scenario-studio/new?after=${id}`} className="mt-4 inline-flex min-h-11 items-center text-sm font-bold text-p-primary">🎬 Створити новий сезон — продовження цієї серії</Link>
      </section>
    </>}
  </div>;
}

