import "server-only";
import { createHash } from "node:crypto";
import { forFamily } from "@/server/db/family-scope";
import { normalizedSchoolSubject, type SchoolEntry, type SchoolEntryView } from "@/lib/eschool";
import { studioDeckId } from "@/server/decks/lesson-deck";
import { entrySubjectId, schoolSubjects } from "./week-prep";

/**
 * D-157a: preparation of the lessons on the synced school schedule happens only on the parent's
 * yes, in «Підготовка на тиждень» (Alex 2026-12-06). This module holds the monthly limit, the
 * subjects suggested (pre-ticked) there, and the ledger of started topics, so a topic is not
 * suggested or paid for twice and launches stop at the limit.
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

/** The key of a prepared diary lesson: one per subject and topic (a lesson without a topic by its diary id). */
export function prepKey(subjectId: string | null, topic: string, lessonId: string | null) {
  const normalized = normalizedTopic(topic);
  return subjectId && normalized ? `${subjectId}:${normalized}` : `lesson:${lessonId ?? normalized}`;
}

/** Topics already started from the week plan (not suggested or paid for twice). D-189: started topics with the Studio project of each (the latest launch wins), so the week plan links to it. */
export async function preparedProjects(familyId: string) {
  return new Map((await readLedger(familyId)).items.filter(item => !item.skipped).map(item => [item.key, item.projectId] as const));
}

/** The monthly limit and what is left of it, from the real AI call log of started topics. */
export async function prepBudget(familyId: string, now = new Date()) {
  const [settings, ledger] = await Promise.all([readAutoPrepSettings(familyId), readLedger(familyId)]);
  const limit = settings?.monthlyUsd ?? AUTO_PREP_DEFAULT_LIMIT;
  const { spent, reserved } = await autoPrepMonthSpend(familyId, ledger.items, now);
  return { limit, spent, reserved, left: Math.max(0, Math.round((limit - spent - reserved) * 100) / 100), settings, estimateUsd: AUTO_PREP_TOPIC_ESTIMATE_USD };
}

/** Records started topics in the monthly ledger. */
export async function recordPrepLaunch(familyId: string, items: Omit<AutoPrepItem, "createdAt">[], now = new Date()) {
  if (!items.length) return;
  const ledger = await readLedger(familyId);
  ledger.items.push(...items.map(item => ({ ...item, createdAt: now.toISOString() })));
  await saveLedger(familyId, ledger);
}

/** The header of «Підготовка на тиждень»: this month's spend against the limit, and the subjects suggested. */
export async function prepOverview(familyId: string, now = new Date()) {
  const [budget, subjects] = await Promise.all([prepBudget(familyId, now), schoolSubjects(familyId)]);
  const allowed = autoPrepSubjectIds(budget.settings, subjects);
  return { monthlyUsd: budget.limit, spent: budget.spent, reserved: budget.reserved, left: budget.left, estimateUsd: budget.estimateUsd, subjects: subjects.map(subject => ({ ...subject, on: allowed.has(subject.id) })) };
}
