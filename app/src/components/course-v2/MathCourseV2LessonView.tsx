"use client";
import { LibraryReadingLink } from "@/components/library/LibraryReadingLink";
import { LessonText } from "@/components/shared/LessonText";

import { MAX_LESSON_QUESTION_CHARS } from "@/lib/lesson-chat";
import { nextActiveLessonHref } from "@/lib/lesson-navigation";

import type { VoiceTarget } from "@/lib/voice";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { LessonNavBar } from "@/components/shared/LessonNavBar";
import { MathText } from "@/components/shared/MathText";
import { OpenTextbookPageButton } from "@/components/shared/BookPageModal";
import { LessonVoicePanel } from "@/components/voice/LessonVoicePanel";
import { NarrationButton } from "@/components/shared/NarrationButton";
import { useAudioPlaybackScope } from "@/components/shared/useAudioPlaybackScope";
import { STEP_NAV_BAR_SPACER_CLASS, StepNavBar } from "@/components/shared/StepNavBar";
import { AutoAdvanceToggle, VoiceModeToggle, useVoiceModeControls } from "@/components/shared/VoiceModeControls";
import { askTopicChatAction } from "@/app/actions/lesson";
import { explainMathCourseV2Action, narrateMathCourseV2Action, revealExerciseSolutionAction } from "@/app/actions/math-course-v2";
import { QuestionCard } from "@/components/course-v2/QuestionCard";
import type { MathCourseV2LessonListItem, MathV2ExerciseView, MathV2LessonView } from "@/server/lessons/mathCourseV2View";

/**
 * S35 — child-facing viewer for one `course_v2_lessons` row (Істер math6
 * part1 full-text package). Two things set this apart from S34's
 * `CourseLessonView.tsx`:
 *
 * 1. Screens are shown ONE AT A TIME with Назад/Далі (package contract:
 *    "подайте їх по одному") — not one long scroll.
 * 2. The test NEVER computes correctness client-side: it calls
 *    `submitQuestionAnswerAction` and only learns the correct option id
 *    from that action's response, after the child has already answered.
 *    This is the fix for the vulnerability documented in
 *    `CourseLessonView.tsx`'s `toLiteratureTestQuestions` (S33/S34) — kept
 *    deliberately un-refactored there (see handback report), but not
 *    repeated here.
 */

// PO complaint 2026-10-07: "якщо увімкнути голосовий режим потім натиснути
// кілька кнопок слухати, то всі модулі читаються підряд і одночасно" — "only
// one thing plays at a time" now lives in `singleAudioPlayback.ts` (shared
// across every course viewer, not copy-pasted per subject — see that
// module's own comment for why and its 2026-10-08 follow-up).
function ListenButton(props: {
  refTable: string; refId: string; field: string; text: string;
  autoPlay?: boolean; onEnded?: () => void;
}) {
  const { refTable, refId, field, text } = props;
  return <NarrationButton {...props} identity={JSON.stringify([refTable, refId, field, text])}
    synthesize={() => narrateMathCourseV2Action({ refTable, refId, field, text })} />;
}

/**
 * PO request 2026-10-07: "кнопка пояснити біля завдання або теми уроку —
 * ШІ має прочитати та пояснити більш розширено". One click, no typing: asks
 * `explainMathCourseV2Action` (same paid `tutor_chat` role as the chat
 * panel) and pushes the answer straight into the shared tutor-chat, opening
 * it — same `pushAndOpen` idea as `LessonRunner.tsx`'s own "💡 Пояснити".
 *
 * PO follow-up (2026-10-07): "ШІ видає лише текст, хоча... «вчитель» міг
 * пояснити голосом" — the explanation now also synthesizes and auto-plays
 * narration, same TTS pipeline as `ListenButton`'s "🔊 Слухати" (reuses the
 * module-level "only one thing plays at a time" singleton above so it can
 * never overlap one of those). The explanation text is cached under a
 * dedicated `field: "explanation"` slot on the SAME screen/exercise row
 * `ListenButton` already narrates (`refTable`/`refId`) — distinct from its
 * `field: "narration"` slot, so the two never collide, and the ownership
 * check `narrateMathCourseV2Action` already does for `ListenButton` covers
 * this call for free. A replay button appears once the audio is ready, so
 * the child can hear it again without asking again (and without re-billing
 * the AI explanation call).
 *
 * PO complaint 2026-10-08 (literature-v2, same bug here): the explanation
 * used to land in the single shared `LessonTopicChat` panel elsewhere on
 * the page — "абсолютно не зручно шукати звідки ШІ читає текст" with many
 * exercises/screens on one page. It now renders directly below THIS
 * button instead (own local state, no `chatRef`) — the shared chat panel
 * stays only for the free-form "💬 Запитати репетитора" question box.
 */
type ExplainButtonProps = { subjectId: string; topicId: string | null; stepText: string; refTable: string; refId: string };
function ExplainButton(props: ExplainButtonProps) {
  return <ScopedExplainButton key={JSON.stringify([props.refTable, props.refId, props.stepText])} {...props} />;
}

function ScopedExplainButton({ subjectId, topicId, stepText, refTable, refId }: ExplainButtonProps) {
  const [state, setState] = useState<{ status: "idle" } | { status: "pending" } | { status: "done"; content: string } | { status: "error"; content: string }>({ status: "idle" });
  const [audio, setAudio] = useState<{ base64: string; mime: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const playback = useAudioPlaybackScope();

  if (!topicId || !stepText.trim()) return null;

  function playAudio(base64: string, mime: string, request = playback.begin(() => setPlaying(false))) {
    if (!request.isCurrent()) return;
    const el = new Audio(`data:${mime};base64,${base64}`);
    setPlaying(true);
    request.play(el, () => setPlaying(false));
  }

  async function explain() {
    if (state.status === "pending") return;
    const request = playback.begin(() => setPlaying(false));
    setState({ status: "pending" });
    setAudio(null);
    try {
      const res = await explainMathCourseV2Action({ subjectId, topicId: topicId!, stepText });
      if (!playback.isMounted()) return;
      const content = res.status === "ok" ? res.content : res.message;
      setState({ status: res.status === "ok" ? "done" : "error", content });
      if (res.status === "ok" && request.isCurrent()) {
        try {
          const narration = await narrateMathCourseV2Action({ refTable, refId, field: "explanation", text: content });
          if (narration.status === "ok" && request.isCurrent()) {
            setAudio({ base64: narration.audioBase64, mime: narration.audioMime });
            playAudio(narration.audioBase64, narration.audioMime, request);
          }
        } catch {
          // Voice is a bonus on top of the text already shown below — a
          // TTS failure here must not surface as an "explain" failure.
        }
      }
    } catch {
      if (!playback.isMounted()) return;
      setState({ status: "error", content: "Не вдалося отримати пояснення. Перевір з’єднання й спробуй ще раз." });
    }
  }

  return (
    <div>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => void explain()} disabled={state.status === "pending"} className="min-h-9 rounded-full border-2 border-line bg-surface px-3 text-xs font-bold disabled:opacity-60">
          {state.status === "pending" ? "Пояснюю…" : state.status === "error" ? "Повторити пояснення" : "💡 Пояснити"}
        </button>
        {audio && (
          <button
            type="button"
            onClick={() => playAudio(audio.base64, audio.mime)}
            disabled={playing}
            className="min-h-9 rounded-full border-2 border-line bg-surface px-3 text-xs font-bold disabled:opacity-60"
          >
            {playing ? "🔊 Грає…" : "🔁 Ще раз"}
          </button>
        )}
      </div>
      {(state.status === "done" || state.status === "error") && (
        <div role={state.status === "error" ? "alert" : undefined} className="mt-2 rounded-xl border border-line bg-surface-alt p-2.5 text-sm">
          <MathText text={state.content} />
        </div>
      )}
      <LessonVoicePanel target={{ kind: "course", refTable, refId }} />
    </div>
  );
}

function ScreenNav({ lesson, voiceMode, autoAdvance, index, onIndexChange, nextLessonHref, videoTopicId }: { lesson: MathV2LessonView; voiceMode: boolean; autoAdvance: boolean; index: number; onIndexChange: (index: number) => void; nextLessonHref: string | null; videoTopicId: string | null }) {
  const screen = lesson.screens[index];
  if (!screen) return <p className="course-note">Екранів ще немає.</p>;

  const isLast = index >= lesson.screens.length - 1;
  // PO request 2026-10-07: "урок... вимагає ручного перимикання «далі»,
  // давай додамо можливість увімкнення режиму автовідтворення" — only
  // meaningful together with voice mode (there is nothing to wait for
  // otherwise, and auto-advancing silent text the child hasn't had time to
  // read would be worse, not better).
  const onNarrationEnded = voiceMode && autoAdvance && !isLast ? () => onIndexChange(Math.min(lesson.screens.length - 1, index + 1)) : undefined;

  return (
    <section className="lesson-study-card">
      {screen.title && <h3>{screen.title}</h3>}
      <LessonText text={screen.displayMd} />
      <div className="mt-2 flex flex-wrap gap-2">
        <ListenButton
          key={screen.id}
          refTable="course_v2_screens"
          refId={screen.id}
          field="narration"
          text={screen.narration}
          autoPlay={voiceMode}
          onEnded={onNarrationEnded}
        />
        <ExplainButton subjectId={lesson.subjectId} topicId={lesson.topicId} stepText={screen.displayMd} refTable="course_v2_screens" refId={screen.id} />
      </div>
      {/* PO complaint 2026-10-16: "кнопки стрибають по екрану" — Назад/Далі
          now live in `StepNavBar`, fixed to the bottom of the viewport
          regardless of this screen's own content length. PO follow-up same
          day: "відкрити підручник... розмістити перед кнопкою далі" — the
          lesson-level textbook link rides along as `middleControl`. */}
      <StepNavBar
        isLessonEnd={isLast}
        nextLessonHref={nextLessonHref}
        videoTopicId={videoTopicId}
        label={`Екран ${index + 1} з ${lesson.screens.length}`}
        backDisabled={index === 0}
        onBack={() => onIndexChange(Math.max(0, index - 1))}
        nextDisabled={index >= lesson.screens.length - 1}
        onNext={() => onIndexChange(Math.min(lesson.screens.length - 1, index + 1))}
        middleControl={
          lesson.textbookMaterialId && (
            <OpenTextbookPageButton
              materialId={lesson.textbookMaterialId}
              title={lesson.textbookTitle ?? lesson.packageTitle}
              pageCount={lesson.textbookPageCount}
              page={lesson.printedPageFrom}
              label="📖 Відкрити підручник"
              numberKeywordHint="вправа"
            />
          )
        }
      />
    </section>
  );
}

/** PO complaint 2026-10-07: "у нас зник ШІ діалог... не можу попросити
 * пояснити завдання чи задачу". Reuses the EXISTING paid tutor-chat path
 * (`askTopicChatAction` — same role/cost as every other topic chat in the
 * app, nothing new) rather than building a parallel chat system; it only
 * needs a topic, no `lesson_sessions` row (its `sessionId` param is already
 * optional — used solely for moderation-event context). */
export interface LessonTopicChatHandle {
  /** PO request 2026-10-07: "💡 Пояснити" next to a screen/exercise pushes
   * the AI's explanation straight into this shared chat panel and opens it
   * — same `pushAndOpen` pattern as the old `LessonRunner.tsx`'s `TopicChat`. */
  pushAndOpen(content: string): void;
}

const LessonTopicChat = forwardRef<LessonTopicChatHandle, { subjectId: string; topicId: string; target?: VoiceTarget }>(function LessonTopicChat({ subjectId, topicId, target }, ref) {
  const [open, setOpen] = useState(true);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<{ author: "child" | "ai"; content: string; libraryLink?: { href: string; label: string } }[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useImperativeHandle(ref, () => ({
    pushAndOpen(content: string) {
      setMessages((prev) => [...prev, { author: "ai", content }]);
      setOpen(true);
    },
  }));

  async function send() {
    const q = question.trim();
    if (!q || pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await askTopicChatAction(null, subjectId, topicId, q, target);
      if (res.status === "ok") { setMessages((prev) => [...prev, { author: "child", content: q }, { author: "ai", content: res.message.content, ...(res.message.libraryLink ? { libraryLink: res.message.libraryLink } : {}) }]); setQuestion(""); }
      else setError(res.message || "Не вдалося надіслати запитання. Спробуй ще раз.");
    } catch {
      setError("Не вдалося надіслати запитання. Текст залишився у полі — спробуй ще раз.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mt-6">
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-sm font-bold text-muted underline">
        💬 Запитати репетитора про цю тему
      </button>
      {open && (
        <div className="mt-2 rounded-2xl border border-line bg-surface p-3.5">
          {messages.length > 0 && (
            <div className="mb-2 flex max-h-80 flex-col gap-1.5 overflow-y-auto text-sm">
              {messages.map((m, i) => (
                <div key={i} className={m.author === "child" ? "font-bold" : "text-muted"}>
                  <LessonText text={m.content} reflow />{m.libraryLink && <LibraryReadingLink link={m.libraryLink} />}
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <textarea
              rows={4}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
              aria-label="Запитання репетитору"
              maxLength={MAX_LESSON_QUESTION_CHARS}
              placeholder="Поясни цю задачу…"
              disabled={pending}
              className="min-h-11 min-w-0 flex-1 rounded-xl border-2 border-line bg-surface px-3 text-sm"
            />
            <button type="button" onClick={() => void send()} disabled={pending || !question.trim()} className="min-h-11 rounded-full bg-primary px-4 text-sm font-bold text-white disabled:opacity-60">
              {pending ? "…" : "Надіслати"}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-1.5 text-xs font-bold text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
});

interface TextbookRef {
  materialId: string;
  title: string;
  pageCount: number | null;
}

function ExerciseCard({
  exercise,
  textbook,
  subjectId,
  topicId,
  onFocusTarget,
}: {
  exercise: MathV2ExerciseView;
  textbook: TextbookRef | null;
  subjectId: string;
  topicId: string | null;
  onFocusTarget: (target: VoiceTarget) => void;
}) {
  const [revealed, setRevealed] = useState<{ hint: string; parts: { label: string; stepsMd: string[]; answerMd: string }[]; sourceIssueWarning: string | null } | null>(null);
  // #414: both actions are visible from the start. D-180 (Alex 2026-12-09, soft): the hint still comes
  // first, so the first press on «Показати розв'язання» shows an unseen hint and the next one opens the steps.
  const [showSolution, setShowSolution] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reveal(full: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await revealExerciseSolutionAction({ exerciseId: exercise.id });
      if (res.status === "ok") {
        if (!full && !res.result.hint.trim()) {
          setError("Для цієї вправи немає підказки. Можеш відкрити розв’язання.");
          return;
        }
        if (!res.result.parts.length) {
          setError("Розбір цієї вправи ще не готовий.");
          return;
        }
        setRevealed(res.result);
        setShowSolution(full && !res.result.hint.trim());
      }
      else setError(res.message);
    } catch (e) {
      setError(`Не вдалося показати розв'язання (${(e as Error).message}). Спробуй ще раз.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="course-exercise-card" onPointerDownCapture={() => onFocusTarget({ kind: "course", refTable: "course_v2_exercises", refId: exercise.id })} onFocusCapture={() => onFocusTarget({ kind: "course", refTable: "course_v2_exercises", refId: exercise.id })}>
      <p className="course-exercise-number">№ {exercise.originalNumber}</p>
      {exercise.hasConstructionTemplate && (
        <p className="course-warning">
          Цю вправу потрібно виконувати з роздрукованим рисунком у реальному масштабі (не вимірюй за екраном).
        </p>
      )}
      <LessonText text={exercise.displayMd} />
      {exercise.assets.map((a) =>
        a.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase Storage URL
          <img key={a.assetKey} src={a.url} alt={a.alt} className="course-exercise-asset" style={{ maxWidth: "100%", height: "auto" }} />
        ) : null,
      )}
      {/* #414: right under the task; below «Пояснити» they were hidden by its voice panel. */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {!revealed && (
          <button type="button" onClick={() => reveal(false)} disabled={busy} className="min-h-12 rounded-full border-2 border-line bg-surface px-3 text-xs font-bold disabled:opacity-60">
            {busy ? "…" : "💡 Підказка"}
          </button>
        )}
        <button type="button" disabled={busy} aria-expanded={showSolution}
          onClick={() => revealed ? setShowSolution(!showSolution) : void reveal(true)}
          className="min-h-12 rounded-full border-2 border-line bg-surface px-4 text-sm font-bold disabled:opacity-60">
          {showSolution ? "Сховати розв'язання" : "Показати розв'язання"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs font-bold text-danger">
          {error}
        </p>
      )}
      {revealed && !showSolution && revealed.hint.trim() && (
        <div className="mt-2 rounded-xl border border-line bg-surface-alt p-2.5 text-sm">
          <p className="font-bold">💡 Підказка</p>
          <MathText text={revealed.hint} />
          <p className="mt-1 text-xs text-muted">Спробуй розв&apos;язати в зошиті. Якщо не виходить — відкрий розв&apos;язання або переходь до наступної задачі.</p>
        </div>
      )}
      {revealed && showSolution && (
        <div className="mt-2 rounded-xl border border-line bg-surface-alt p-3 text-base leading-loose">
          {revealed.hint.trim() && <p className="mb-1"><span className="font-bold">💡 Підказка: </span><MathText text={revealed.hint} /></p>}
          {revealed.sourceIssueWarning && <p className="course-warning">{revealed.sourceIssueWarning}</p>}
          {revealed.parts.map((p, i) => (
            <div key={i} className="mb-2">
              {p.label && <p className="font-bold">{p.label})</p>}
              <ol className="list-decimal pl-5">
                {p.stepsMd.map((s, j) => (
                  <li key={j}>
                    <MathText text={s} />
                  </li>
                ))}
              </ol>
              <p className="font-bold">
                Відповідь: <MathText text={p.answerMd} />
              </p>
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ListenButton refTable="course_v2_exercises" refId={exercise.id} field="narration" text={exercise.narration} />
        <ExplainButton subjectId={subjectId} topicId={topicId} stepText={exercise.displayMd} refTable="course_v2_exercises" refId={exercise.id} />
        {textbook && (
          <OpenTextbookPageButton materialId={textbook.materialId} title={textbook.title} pageCount={textbook.pageCount} page={exercise.printedPage} numberKeywordHint="вправа" />
        )}
      </div>
    </li>
  );
}

const EXERCISES_PER_PAGE = 10;

/** PO feedback 2026-10-07: a lesson can have 90+ linked exercises — rendered
 * as one long scroll, this was exactly the "гортання 10 сторінок" problem
 * the nav bar/pagination work was meant to avoid, just for exercises
 * instead of textbook-page images this time. Same windowed-index pattern
 * as `ScreenNav` above. */
function ExerciseList({
  exercises,
  textbook,
  subjectId,
  topicId,
  onFocusTarget,
}: {
  exercises: MathV2ExerciseView[];
  textbook: TextbookRef | null;
  subjectId: string;
  topicId: string | null;
  onFocusTarget: (target: VoiceTarget) => void;
}) {
  const [page, setPage] = useState(0);
  const pageCount = Math.ceil(exercises.length / EXERCISES_PER_PAGE);
  const start = page * EXERCISES_PER_PAGE;
  const visible = exercises.slice(start, start + EXERCISES_PER_PAGE);

  return (
    <>
      <p className="course-eyebrow">
        Сторінка {page + 1} з {pageCount} (вправи {start + 1}–{Math.min(start + EXERCISES_PER_PAGE, exercises.length)} з {exercises.length})
      </p>
      <ol className="course-exercise-list" start={start + 1}>
        {visible.map((e) => (
          <ExerciseCard key={e.exerciseKey} exercise={e} textbook={textbook} subjectId={subjectId} topicId={topicId} onFocusTarget={onFocusTarget} />
        ))}
      </ol>
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="min-h-11 rounded-full border-2 border-line bg-surface px-3.5 text-sm font-bold disabled:opacity-40">
          ← Назад
        </button>
        <button
          type="button"
          disabled={page >= pageCount - 1}
          onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
          className="min-h-11 rounded-full border-2 border-line bg-surface px-3.5 text-sm font-bold disabled:opacity-40"
        >
          Далі →
        </button>
      </div>
    </>
  );
}

const KIND_LABEL: Record<MathV2LessonView["kind"], string> = {
  lesson: "Параграф",
  review: "Повторення",
  assessment: "Самостійна/перевірочна робота",
};

export function MathCourseV2LessonScreen({ lesson, packageLessons, hasVideoLesson, videoLessonTopicId }: { lesson: MathV2LessonView; packageLessons: MathCourseV2LessonListItem[]; hasVideoLesson?: boolean; videoLessonTopicId?: string | null }) {
  const chatRef = useRef<LessonTopicChatHandle>(null);
  const [screenIndex, setScreenIndex] = useState(0);
  const [chatTarget, setChatTarget] = useState<VoiceTarget | undefined>(() => lesson.screens[0]
    ? { kind: "course", refTable: "course_v2_screens", refId: lesson.screens[0].id }
    : lesson.exercises[0] ? { kind: "course", refTable: "course_v2_exercises", refId: lesson.exercises[0].id } : undefined);
  function changeScreenIndex(index: number) {
    setScreenIndex(index);
    const screen = lesson.screens[index];
    if (screen) setChatTarget({ kind: "course", refTable: "course_v2_screens", refId: screen.id });
  }
  const { voiceMode, autoAdvance, changeVoiceMode, changeAutoAdvance } = useVoiceModeControls("mathCourseV2");

  const textbook: TextbookRef | null = lesson.textbookMaterialId
    ? { materialId: lesson.textbookMaterialId, title: lesson.textbookTitle ?? lesson.packageTitle, pageCount: lesson.textbookPageCount }
    : null;

  return (
    <article className={`course-lesson ${STEP_NAV_BAR_SPACER_CLASS}`}>
      <LessonNavBar
        subjectId={lesson.subjectId}
        courseNav={{ basePath: "/math-course-v2", currentLessonId: lesson.id, lessons: packageLessons, topicId: lesson.topicId }}
        videoLessonTopicId={videoLessonTopicId ?? (hasVideoLesson ? lesson.topicId : null)}
        extraControls={
          <>
            <VoiceModeToggle voiceMode={voiceMode} onChange={changeVoiceMode} />
            <AutoAdvanceToggle autoAdvance={autoAdvance} voiceMode={voiceMode} onChange={changeAutoAdvance} />
          </>
        }
      />
      <header>
        <p className="course-eyebrow">
          {KIND_LABEL[lesson.kind]} · {lesson.packageTitle}
        </p>
        <h1>{lesson.title}</h1>
        {lesson.printedPageFrom != null && (
          <p className="course-pages">
            Підручник: с. {lesson.printedPageFrom}
            {lesson.printedPageTo != null && lesson.printedPageTo !== lesson.printedPageFrom ? `–${lesson.printedPageTo}` : ""}
          </p>
        )}
        {lesson.status === "needs_review" && <p className="course-warning">Цей урок ще потребує перевірки дорослого.</p>}
      </header>

      {lesson.objectives.length > 0 && (
        <section>
          <h2>Чого навчимось</h2>
          <ul>
            {lesson.objectives.map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        </section>
      )}

      <ScreenNav lesson={lesson} voiceMode={voiceMode} autoAdvance={autoAdvance} index={screenIndex} onIndexChange={changeScreenIndex} nextLessonHref={nextActiveLessonHref("/math-course-v2", lesson.id, packageLessons)} videoTopicId={videoLessonTopicId ?? (hasVideoLesson ? lesson.topicId : null)} />

      {lesson.topicId && <LessonTopicChat ref={chatRef} subjectId={lesson.subjectId} topicId={lesson.topicId} target={chatTarget} />}

      {lesson.exercises.length > 0 && (
        <section>
          <h2>Вправи з підручника</h2>
          <ExerciseList exercises={lesson.exercises} textbook={textbook} subjectId={lesson.subjectId} topicId={lesson.topicId} onFocusTarget={setChatTarget} />
        </section>
      )}

      {lesson.quizQuestions.length > 0 && (
        <section>
          <h2>{lesson.quizTitle ?? "Тест"}</h2>
          <ol className="lit-test-list">
            {lesson.quizQuestions.map((q) => (
              <QuestionCard key={q.id} question={q} listenButton={<ListenButton refTable="course_v2_questions" refId={q.id} field="narration" text={q.narration} />} />
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}
