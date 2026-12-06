import "server-only";
import { createHash } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { listSchoolEntries } from "@/server/eschool/store";
import { normalizedSchoolSubject, type SchoolEntry, type SchoolEntryView } from "@/lib/eschool";
import { schoolPrepRequest } from "@/lib/school-week";
import { weekTopicHint } from "@/lib/school-week-topics";
import { studioRequestSchema } from "@/lib/studio";
import { studioDeckId } from "@/server/decks/lesson-deck";
import { entrySubjectId, schoolSubjects, subjectBaseTopics } from "./week-prep";
import { savePrepQueue, type PrepQueueItem } from "./prep-queue";
import { readStudioProject } from "./store";

/**
 * D-157: preparation of the lessons on the synced school schedule. The topics of the next two
 * weeks are PROPOSED to the parent (Alex 2026-12-06: nothing is generated without his yes);
 * each topic he approves becomes an ordinary autonomous Studio project with a narrated
 * presentation, within his monthly limit. Each topic is prepared (or skipped) once.
 */
export const AUTO_PREP_SETTINGS = "studio.auto-prep-settings";
export const AUTO_PREP_LEDGER = "studio.auto-prep";
export const AUTO_PREP_LIMITS = [100, 200, 300] as const;
/** Alex 2026-12-06: up to $300 a month. */
export const AUTO_PREP_DEFAULT_LIMIT = 300;
/** Days ahead (today included) whose lessons are prepared. */
export const AUTO_PREP_DAYS = 14;
/** Typical full cost of one topic (Studio lesson + presentation + pictures + checks), docs/03. */
export const AUTO_PREP_TOPIC_ESTIMATE_USD = 4;
/** The Studio text budget of one topic; the presentation has its own accounting. */
export const AUTO_PREP_STUDIO_BUDGET_USD = 2;
/** Topics one approval may start at once. */
export const AUTO_PREP_PER_RUN = 20;

/** subjectIds: the subjects prepared automatically; null = the default set (AUTO_PREP_DEFAULT_SUBJECTS). */
export interface AutoPrepSettings { version: 1; monthlyUsd: number; updatedAt: string; subjectIds?: string[] | null }

/** Alex 2026-12-06: not every subject. By default the knowledge subjects that gain most from an
 * illustrated narrated lesson; foreign languages, arts, technologies, PE and health are left to the parent. */
const DEFAULT_SUBJECT = /математ|алгебр|геометр|українська мова|література|історі|географ|природ|біолог|фізик|хімі/i;
export function defaultAutoPrepSubject(name: string) { return DEFAULT_SUBJECT.test(name); }
/** The subjects automatic preparation takes, from the parent's choice or the default set. */
export function autoPrepSubjectIds(settings: Pick<AutoPrepSettings, "subjectIds"> | null, subjects: readonly { id: string; name: string }[]) {
  const chosen = settings?.subjectIds;
  return new Set(Array.isArray(chosen) ? chosen.filter(id => subjects.some(subject => subject.id === id)) : subjects.filter(subject => defaultAutoPrepSubject(subject.name)).map(subject => subject.id));
}
/** A started topic, or one the parent skipped (skipped: true, no project). */
export interface AutoPrepItem { key: string; projectId: string; label: string; date: string; createdAt: string; skipped?: boolean }
interface AutoPrepLedger { version: 1; items: AutoPrepItem[] }

function uuidFrom(text: string) {
  const bytes = createHash("sha256").update(text).digest().subarray(0, 16); bytes[6] = (bytes[6]! & 15) | 80; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex"); return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const settingsId = (familyId: string) => uuidFrom(`${AUTO_PREP_SETTINGS}:${familyId}`);
const ledgerId = (familyId: string) => uuidFrom(`${AUTO_PREP_LEDGER}:${familyId}`);

export function kyivDate(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kiev", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}
export function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10);
}
/** The same school topic written slightly differently («§ 12. Дроби», «Дроби.») is one topic. */
export function normalizedTopic(topic: string) {
  return topic.toLocaleLowerCase("uk").replace(/[’'ʼ`]/g, "").replace(/§\s*\d+[.,]?/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export interface AutoPrepCandidate { lesson: SchoolEntryView; homework: SchoolEntry[]; subjectId: string; key: string; date: string; label: string }

/** Lessons of the next days with a teacher's topic, one per subject and topic, nearest first. */
export function autoPrepCandidates(entries: readonly SchoolEntryView[], subjects: readonly { id: string; name: string }[], today: string, days = AUTO_PREP_DAYS): AutoPrepCandidate[] {
  const last = addDays(today, days - 1);
  const lessons = entries.filter(view => view.entry.source.kind === "lesson" && !view.entry.source.cancelled && view.entry.source.topic.trim().length >= 3
    && view.entry.source.lessonDate >= today && view.entry.source.lessonDate <= last)
    .sort((a, b) => a.entry.source.lessonDate.localeCompare(b.entry.source.lessonDate) || (a.entry.source.schedule?.number ?? 99) - (b.entry.source.schedule?.number ?? 99));
  const seen = new Set<string>(); const result: AutoPrepCandidate[] = [];
  for (const view of lessons) {
    const subjectId = entrySubjectId(view.entry, subjects);
    const topic = normalizedTopic(view.entry.source.topic);
    if (!subjectId || !topic) continue;
    const key = `${subjectId}:${topic}`;
    if (seen.has(key)) continue; seen.add(key);
    const date = view.entry.source.lessonDate;
    const homework = entries.map(item => item.entry).filter(entry => entry.source.kind === "homework" && !entry.source.cancelled && entry.source.dueDate === date
      && normalizedSchoolSubject(entry.source.subject) === normalizedSchoolSubject(view.entry.source.subject)).slice(0, 6);
    result.push({ lesson: view, homework, subjectId, key, date, label: `${view.entry.source.subject} — ${view.entry.source.topic.trim().slice(0, 80)}` });
  }
  return result;
}

export async function readAutoPrepSettings(familyId: string): Promise<AutoPrepSettings | null> {
  const { data } = await forFamily(familyId).select("jobs", "payload").eq("id", settingsId(familyId)).eq("type", AUTO_PREP_SETTINGS).maybeSingle<{ payload: AutoPrepSettings }>();
  return data?.payload?.version === 1 ? data.payload : null;
}
export async function saveAutoPrepSettings(familyId: string, changes: { monthlyUsd?: number; subjectIds?: string[] | null }) {
  const previous = await readAutoPrepSettings(familyId);
  const monthlyUsd = changes.monthlyUsd ?? previous?.monthlyUsd ?? AUTO_PREP_DEFAULT_LIMIT;
  if (!(AUTO_PREP_LIMITS as readonly number[]).includes(monthlyUsd)) throw new Error("Невідомий ліміт.");
  const subjectIds = changes.subjectIds !== undefined ? changes.subjectIds : previous?.subjectIds ?? null;
  const payload: AutoPrepSettings = { version: 1, monthlyUsd, updatedAt: new Date().toISOString(), subjectIds };
  const scope = forFamily(familyId), id = settingsId(familyId);
  const inserted = await scope.insert("jobs", { id, type: AUTO_PREP_SETTINGS, status: "done", payload });
  if (inserted.error?.code === "23505") { const updated = await scope.update("jobs", { payload }).eq("id", id).eq("type", AUTO_PREP_SETTINGS); if (updated.error) throw new Error("Не вдалося зберегти ліміт."); }
  else if (inserted.error) throw new Error("Не вдалося зберегти ліміт.");
}

async function readLedger(familyId: string): Promise<AutoPrepLedger> {
  const { data } = await forFamily(familyId).select("jobs", "payload").eq("id", ledgerId(familyId)).eq("type", AUTO_PREP_LEDGER).maybeSingle<{ payload: AutoPrepLedger }>();
  return data?.payload?.version === 1 ? data.payload : { version: 1, items: [] };
}
async function saveLedger(familyId: string, ledger: AutoPrepLedger) {
  const scope = forFamily(familyId), id = ledgerId(familyId);
  const payload = { ...ledger, items: ledger.items.slice(-400) };
  const inserted = await scope.insert("jobs", { id, type: AUTO_PREP_LEDGER, status: "done", payload });
  if (inserted.error?.code === "23505") await scope.update("jobs", { payload }).eq("id", id).eq("type", AUTO_PREP_LEDGER);
}

/** What automatic preparation has spent this calendar month (Kyiv), from the real AI call log,
 * plus what topics started in the last two days may still spend. */
export async function autoPrepMonthSpend(familyId: string, items: readonly AutoPrepItem[], now = new Date()) {
  const monthStart = new Date(`${kyivDate(now).slice(0, 7)}-01T00:00:00+02:00`).toISOString();
  const recent = items.filter(item => !item.skipped && item.projectId && item.createdAt >= new Date(now.getTime() - 40 * 86400000).toISOString());
  const refs = new Map<string, string>();
  for (const item of recent) { refs.set(item.projectId, item.projectId); refs.set(studioDeckId(familyId, item.projectId, 0), item.projectId); }
  const byItem = new Map<string, number>(); let spent = 0;
  const ids = [...refs.keys()];
  for (let index = 0; index < ids.length; index += 100) {
    const { data } = await forFamily(familyId).select("ai_calls", "ref_id,cost_usd").eq("ref_table", "jobs").in("ref_id", ids.slice(index, index + 100)).gte("created_at", monthStart).returns<{ ref_id: string; cost_usd: number | string | null }[]>();
    for (const row of data ?? []) { const cost = Number(row.cost_usd) || 0; spent += cost; const owner = refs.get(row.ref_id)!; byItem.set(owner, (byItem.get(owner) ?? 0) + cost); }
  }
  const fresh = new Date(now.getTime() - 2 * 86400000).toISOString();
  const reserved = recent.filter(item => item.createdAt >= fresh).reduce((sum, item) => sum + Math.max(0, AUTO_PREP_TOPIC_ESTIMATE_USD - (byItem.get(item.projectId) ?? 0)), 0);
  return { spent: Math.round(spent * 100) / 100, reserved: Math.round(reserved * 100) / 100 };
}

export type AutoPrepRun = { status: "ok"; launched: AutoPrepItem[]; waiting: number; spent: number; reserved: number; limit: number };

async function proposals(familyId: string, childId: string, settings: AutoPrepSettings | null, ledger: AutoPrepLedger, now: Date) {
  const [{ entries }, subjects] = await Promise.all([listSchoolEntries(familyId, childId), schoolSubjects(familyId)]);
  const done = new Set(ledger.items.map(item => item.key));
  const allowed = autoPrepSubjectIds(settings, subjects);
  const todo = autoPrepCandidates(entries, subjects, kyivDate(now)).filter(candidate => !done.has(candidate.key) && allowed.has(candidate.subjectId));
  return { entries, subjects, todo };
}

/** Starts the topics the parent approved (by key), nearest first, while they fit in the monthly limit. */
export async function planAutoPrep(familyId: string, childId: string, keys: readonly string[], now = new Date()): Promise<AutoPrepRun> {
  const [settings, ledger] = await Promise.all([readAutoPrepSettings(familyId), readLedger(familyId)]);
  const limit = settings?.monthlyUsd ?? AUTO_PREP_DEFAULT_LIMIT;
  const approved = new Set(keys);
  const { entries, subjects, todo: all } = await proposals(familyId, childId, settings, ledger, now);
  const todo = all.filter(candidate => approved.has(candidate.key));
  const { spent, reserved } = await autoPrepMonthSpend(familyId, ledger.items, now);
  const { data: year } = await forFamily(familyId).select("academic_years", "grade").eq("status", "active").limit(1).maybeSingle<{ grade: number }>();
  const grade = year?.grade ?? 6;
  const { startStudio } = await import("./workflow");
  const { kickStudio } = await import("./wake");
  const launched: AutoPrepItem[] = [];
  let budget = limit - spent - reserved;
  const topicsOf = new Map<string, Awaited<ReturnType<typeof subjectBaseTopics>>>();
  for (const candidate of todo) {
    if (launched.length >= AUTO_PREP_PER_RUN || budget < AUTO_PREP_TOPIC_ESTIMATE_USD) break;
    try {
      if (!topicsOf.has(candidate.subjectId)) topicsOf.set(candidate.subjectId, await subjectBaseTopics(familyId, candidate.subjectId));
      const topics = topicsOf.get(candidate.subjectId)!;
      const history = entries.filter(view => entrySubjectId(view.entry, subjects) === candidate.subjectId);
      const hint = weekTopicHint(candidate.lesson.entry, candidate.homework, history, topics);
      // An existing lesson of the same topic is extended, never duplicated (D-144).
      const base = hint && hint.how !== "predicted" ? { topicId: hint.topicId, title: hint.title, extend: true, predicted: false } : null;
      const request = studioRequestSchema.parse(schoolPrepRequest(candidate.lesson.entry, candidate.homework, { wish: "", narratedDeck: true, budgetUsd: AUTO_PREP_STUDIO_BUDGET_USD, grade, subjectId: candidate.subjectId, base }));
      const projectId = uuidFrom(`auto-prep:${familyId}:${candidate.key}`);
      const existing = await readStudioProject(familyId, projectId);
      if (!existing) { await startStudio(familyId, request, projectId); kickStudio(familyId, projectId); }
      const item = { key: candidate.key, projectId, label: candidate.label, date: candidate.date, createdAt: now.toISOString() };
      launched.push(item); ledger.items.push(item); budget -= AUTO_PREP_TOPIC_ESTIMATE_USD;
    } catch (error) { console.error(`auto prep item failed: ${(error as Error).message}`); }
  }
  if (launched.length) {
    await saveLedger(familyId, ledger);
    const queueItems: PrepQueueItem[] = launched.map(item => ({ label: item.label, date: item.date, projectId: item.projectId, error: null }));
    await savePrepQueue(familyId, uuidFrom(`auto-prep-queue:${familyId}:${now.toISOString()}`), { version: 1, createdAt: now.toISOString(), budgetUsd: AUTO_PREP_STUDIO_BUDGET_USD, items: queueItems }).catch(() => undefined);
  }
  return { status: "ok", launched, waiting: todo.length - launched.length, spent, reserved, limit };
}

/** The parent says «не готувати» to topics: they are not proposed again. */
export async function skipAutoPrep(familyId: string, childId: string, keys: readonly string[], now = new Date()) {
  const [settings, ledger] = await Promise.all([readAutoPrepSettings(familyId), readLedger(familyId)]);
  const { todo } = await proposals(familyId, childId, settings, ledger, now);
  const skip = todo.filter(candidate => keys.includes(candidate.key));
  if (!skip.length) return 0;
  ledger.items.push(...skip.map(candidate => ({ key: candidate.key, projectId: "", label: candidate.label, date: candidate.date, createdAt: now.toISOString(), skipped: true })));
  await saveLedger(familyId, ledger);
  return skip.length;
}

/** What the parent sees: the limit, this month's spend, topics waiting for a yes, and the topics already started. */
export async function autoPrepOverview(familyId: string, childId: string, now = new Date()) {
  const [settings, ledger] = await Promise.all([readAutoPrepSettings(familyId), readLedger(familyId)]);
  const [month, { subjects, todo }] = await Promise.all([autoPrepMonthSpend(familyId, ledger.items, now), proposals(familyId, childId, settings, ledger, now)]);
  const allowed = autoPrepSubjectIds(settings, subjects);
  return {
    monthlyUsd: settings?.monthlyUsd ?? AUTO_PREP_DEFAULT_LIMIT, ...month,
    estimateUsd: AUTO_PREP_TOPIC_ESTIMATE_USD,
    proposals: todo.map(candidate => ({ key: candidate.key, date: candidate.date, subject: candidate.lesson.entry.source.subject, topic: candidate.lesson.entry.source.topic.trim().slice(0, 160), homework: candidate.homework.length })),
    recent: ledger.items.filter(item => !item.skipped).slice(-12).reverse(),
    subjects: subjects.map(subject => ({ ...subject, on: allowed.has(subject.id) })),
  };
}

