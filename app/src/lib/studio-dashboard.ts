import { isHeldDeck } from "./release-gate";
import { studioStateLabels, type StudioState } from "./studio";
import type { DeckProgressView } from "./deck-progress";

/** D-189 (Alex 2026-12-13): one glance at the Майстерня — what is being prepared now (with
 * progress), what is ready for the parent, and what stopped and needs a click. */
export interface DashboardProjectRow {
  id: string; updated_at: string; title: string | null; requestTitle: string | null; subjectId: string | null; subjectName: string | null;
  state: string; phase: string | null; cursor: string | number | null; lessonCount: string | number | null; output: string | null; publication: string | null;
  error?: string | null; code?: string | null; recoveries?: string | number | null;
}
export interface DashboardDeckRow {
  id: string; updated_at: string; title: string | null; subjectId: string | null; state: string; published: string | boolean | null; video: string | null; error?: string | null;
  /** D-241: the lesson's own video on YouTube (deck_card.youtube). */
  youtube?: string | null; youtubeVideo?: string | null;
}
export interface DashboardProgress { steps: string[]; active: number; detail: string; count?: { done: number; total: number; label: string } }
export interface DashboardItem {
  id: string; kind: "lesson" | "presentation" | "course"; title: string; subject: string; href: string; status: string; updatedAt: string;
  progress?: DashboardProgress;
  /** D-204: a stopped item whose lesson already exists again (being prepared, ready or published). */
  duplicate?: boolean;
  /** A project of several lessons. */
  course?: boolean;
  /** D-210: why it stopped and whether the supervisor will continue it by itself. */
  note?: string;
}
export interface StudioDashboard {
  working: DashboardItem[]; ready: DashboardItem[]; attention: DashboardItem[];
  /** D-204: stopped copies of lessons that exist again; nothing depends on them. */
  leftovers: DashboardItem[];
  /** D-225: courses whose modules the parent stopped — one card per course, not one per module. */
  paused: DashboardItem[];
  /** Lessons and presentations the child already sees. */
  published: number;
  /** D-241: lessons and course modules already on YouTube (also those the child does not see). */
  onYouTube: number;
}

const ACTIVE = new Set(["planning", "generating", "publishing"]);
const ATTENTION = new Set(["failed", "paused", "needs_changes"]);
const num = (value: string | number | null) => Number(value) || 0;
const yes = (value: string | boolean | null) => value === true || value === "true";

function projectProgress(row: DashboardProjectRow): DashboardProgress {
  const lessons = Math.max(1, num(row.lessonCount));
  const lesson = Math.min(lessons, num(row.cursor) + 1);
  if (row.output === "presentation") {
    const steps = ["Джерела й план", "Передача на презентацію"];
    return { steps, active: row.state === "generating" ? 1 : 0, detail: row.state === "generating" ? "Передаємо план команді презентації" : "Шукаємо джерела й складаємо план" };
  }
  const steps = ["План", "Зміст уроку", "Перевірка", "Публікація"];
  const phase = row.phase ?? "";
  const active = row.state === "publishing" ? 3 : row.state === "planning" || ["resolve", "assess", "analyze", "outline", "plan"].includes(phase) ? 0
    : phase === "review" || phase === "repair" ? 2 : 1;
  const detail = active === 0 ? "Складаємо план і шукаємо джерела" : active === 2 ? (phase === "repair" ? "Виправляємо зауваження рецензента" : "Рецензент перевіряє урок")
    : active === 3 ? "Зберігаємо урок для дитини" : "Автор готує зміст і схеми";
  return { steps, active, detail, count: lessons > 1 ? { done: lesson - 1, total: lessons, label: "Уроків курсу готово" } : undefined };
}

/** Reasons a stopped lesson cannot get past without the parent: money, keys, its own budget. */
const PERSON = new Set(["STUDIO-AI-FUNDS", "STUDIO-BUDGET", "STUDIO-CONFIG", "STUDIO-AI-AUTH", "STUDIO-CAP", "STUDIO-CONTEXT", "STUDIO-AI-REQUEST-SCHEMA"]);
const MONEY = /кошт|баланс|поповн|quota|ліміт/iu;
/** The supervisor waits at most two hours before its next restart; a stop older than that was given up. */
const SELF_REPAIR = 130 * 60_000;
const repairing = (updatedAt: string, now: number) => now - Date.parse(updatedAt) < SELF_REPAIR;

const short = (text: string) => text.length > 260 ? `${text.slice(0, 257).trimEnd()}…` : text;
/** D-210: the card says what stopped it and what happens next, in the parent's words. */
export function stopNote(row: Pick<DashboardProjectRow, "error" | "code" | "recoveries">): string {
  const code = row.code ?? "";
  if (code === "STUDIO-AI-FUNDS") return short((row.error ?? "").replace(/^STUDIO-AI-FUNDS · етап \S+: /u, "").replace(/^з/u, "З"));
  if (code === "STUDIO-BUDGET") return "Вичерпано місячний ліміт застосунку на ШІ. Збільш його в «Бюджет і моделі» — підготовка продовжиться сама протягом години.";
  if (["STUDIO-CONFIG", "STUDIO-AI-AUTH"].includes(code)) return "Сервіс ШІ відхилив ключ або модель не налаштована. Перевір «Бюджет і моделі»; наглядач повторює щогодини.";
  if (["STUDIO-CAP", "STUDIO-CONTEXT", "STUDIO-AI-REQUEST-SCHEMA"].includes(code)) return "Тут потрібне твоє рішення: відкрий картку, щоб побачити причину.";
  const done = num(row.recoveries ?? null);
  return done >= 4 ? "Наглядач уже 4 рази перезапускав цей крок без успіху. Відкрий картку або натисни «Перезапустити»." : "Наглядач перезапустить підготовку автоматично за кілька хвилин.";
}
/** D-225: a deck the parent stopped himself (D-195 / D-217), not a failure. */
export const parentStoppedDeck = (row: Pick<DashboardDeckRow, "state" | "error">) => row.state === "error" && /^Підготовку зупинено/u.test(row.error ?? "");
/** D-225: which course a module deck belongs to (deck id → course project). */
export interface DeckCourseLink { projectId: string; title: string; /** D-241: a module of an adult course (never shown to the child). */ adult?: boolean }
/** D-241: the lesson's video is already on a YouTube channel. */
export const deckOnYouTube = (row: Pick<DashboardDeckRow, "youtube" | "youtubeVideo">) => row.youtube === "ready" && !!row.youtubeVideo;
const modulesWord = (count: number) => count % 10 === 1 && count % 100 !== 11 ? "модуль" : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? "модулі" : "модулів";
function deckNote(error: string | null | undefined): string {
  if (/^Підготовку зупинено/u.test(error ?? "")) return "Зупинено тобою. Відкрий і натисни «Продовжити», коли будеш готовий.";
  if (isHeldDeck(error)) return `${error} Відкрий урок: там видно зауваження й кнопки.`;
  return MONEY.test(error ?? "") ? short(error!) : "Наглядач перезапустить презентацію автоматично (до 3 разів).";
}
export function studioDashboard(projects: readonly DashboardProjectRow[], decks: readonly DashboardDeckRow[], subjects: ReadonlyMap<string, string>,
  deckProgress: ReadonlyMap<string, DeckProgressView> = new Map(), deckCourses: ReadonlyMap<string, DeckCourseLink> = new Map(), now = Date.now()): StudioDashboard {
  const subjectOf = (id: string | null, fallback?: string | null) => (id ? subjects.get(id) : undefined) ?? fallback ?? "Окремий урок";
  const working: DashboardItem[] = [], ready: DashboardItem[] = [], attention: DashboardItem[] = [];
  const paused = new Map<string, DashboardItem & { count: number }>();
  // D-241: ready adult modules not yet on YouTube, one card per course (the parent's next step is «Викласти курс»).
  const adultReady = new Map<string, DashboardItem & { count: number }>();
  let published = 0, onYouTube = 0;
  const liveTitles: DashboardItem[] = [];
  for (const row of projects) {
    const state = row.state as StudioState;
    const base = { id: row.id, kind: "lesson" as const, title: (row.title || row.requestTitle || "Урок без назви").trim(), subject: subjectOf(row.subjectId, row.subjectName),
      href: `/parent/studio/${row.id}`, status: studioStateLabels[state] ?? "Невідомий стан", updatedAt: row.updated_at, ...(num(row.lessonCount) > 1 ? { course: true } : {}) };
    if (ACTIVE.has(row.state)) working.push({ ...base, progress: projectProgress(row) });
    // Alex 2026-12-25 «я сам нічого не роблю»: what the supervisor restarts by itself is not his job.
    else if (row.state === "failed" && !PERSON.has(row.code ?? "") && num(row.recoveries ?? null) < 4 && repairing(row.updated_at, now)) working.push({ ...base, status: "Агенти самі усувають збій", note: stopNote(row) });
    else if (ATTENTION.has(row.state)) attention.push(row.state === "failed" ? { ...base, note: stopNote(row) } : base);
    // A presentation-only project hands over to its presentation: the presentation row shows it from here.
    // D-217: a course waits after its plan for the parent to review it and add screenshots.
    else if (row.state === "plan_ready") ready.push({ ...base, status: "План готовий: переглянь, додай скріни й запусти" });
    else if (row.state === "ready" && row.output !== "presentation") ready.push({ ...base, status: "Готово: переглянь і опублікуй" });
    else if (row.state === "published") { published += 1; liveTitles.push(base); }
  }
  for (const row of decks) {
    const base = { id: row.id, kind: "presentation" as const, title: (row.title || "Презентація").trim(), subject: subjectOf(row.subjectId),
      href: `/parent/studio/presentations/${row.id}`, status: "", updatedAt: row.updated_at };
    const progress = deckProgress.get(row.id);
    const course = deckCourses.get(row.id);
    if (course && parentStoppedDeck(row)) {
      // Alex 2026-12-18: 14 stopped modules flooded «Потрібна твоя увага» with restart/delete buttons.
      const group = paused.get(course.projectId) ?? { id: course.projectId, kind: "course" as const, title: course.title, subject: base.subject,
        href: `/parent/studio/${course.projectId}#modules`, status: "", updatedAt: row.updated_at, count: 0 };
      group.count += 1;
      if (row.updated_at > group.updatedAt) group.updatedAt = row.updated_at;
      paused.set(course.projectId, group);
    }
    else if (row.state === "processing") working.push({ ...base, status: "Готуємо презентацію", progress });
    else if (row.state === "error" && !parentStoppedDeck(row) && !isHeldDeck(row.error) && !MONEY.test(row.error ?? "") && repairing(row.updated_at, now)) working.push({ ...base, status: "Агенти самі усувають збій", note: deckNote(row.error) });
    else if (row.state === "error") attention.push({ ...base, status: "Підготовка презентації зупинилась", note: deckNote(row.error) });
    // Alex 2026-12-19: «якщо курс уже на ютюб, то чому відео там?» — a video on the channel is done.
    else if (row.state === "ready" && deckOnYouTube(row)) { onYouTube += 1; if (yes(row.published)) published += 1; liveTitles.push(base); }
    else if (row.state === "ready" && course?.adult) {
      if (row.youtube === "pending") working.push({ ...base, status: "Викладається на YouTube" });
      else {
        const group = adultReady.get(course.projectId) ?? { id: course.projectId, kind: "course" as const, title: course.title, subject: "Курс для дорослих",
          href: `/parent/studio/${course.projectId}`, status: "", updatedAt: row.updated_at, count: 0 };
        group.count += 1;
        if (row.updated_at > group.updatedAt) group.updatedAt = row.updated_at;
        adultReady.set(course.projectId, group);
      }
    }
    else if (row.state === "ready" && !yes(row.published)) ready.push({ ...base, status: row.video === "pending" ? "Можна переглядати · відео MP4 ще збирається" : "Готово: переглянь і опублікуй", progress: row.video === "pending" ? progress : undefined });
    else if (row.state === "ready") { published += 1; liveTitles.push(base); }
  }
  for (const { count, ...item } of adultReady.values()) ready.push({ ...item, status: `Готово ${count} ${modulesWord(count)}: переглянь і виклади курс на YouTube`,
    note: "Дитина курсів для дорослих не бачить. Кнопка «Викласти курс на YouTube» — на сторінці курсу." });
  const newest = (a: DashboardItem, b: DashboardItem) => b.updatedAt.localeCompare(a.updatedAt);
  // D-204: Alex makes a new lesson when one stops; the stopped copy is then only clutter.
  const key = (subject: string, title: string) => `${subject}|${title.toLocaleLowerCase("uk").replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
  const alive = new Set(liveTitles.concat(working, ready).map(item => key(item.subject, item.title)));
  const marked = attention.map(item => alive.has(key(item.subject, item.title)) ? { ...item, duplicate: true } : item);
  const pausedItems = [...paused.values()].map(({ count, ...item }) => ({ ...item, status: `${count} ${modulesWord(count)} на паузі`,
    note: "Ти зупинив ці модулі. Відкрий курс і натисни «Продовжити модулі», коли будеш готовий." }));
  return { working: working.sort(newest), ready: ready.sort(newest), attention: marked.filter(item => !item.duplicate).sort(newest), leftovers: marked.filter(item => item.duplicate).sort(newest), paused: pausedItems.sort(newest), published, onYouTube };
}
