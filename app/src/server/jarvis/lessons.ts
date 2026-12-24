import "server-only";
import { z } from "zod";
import { BRAINSTORM_TYPE, type DevOwner } from "@/lib/brainstorm";
import { MAX_LESSONS, lessonText, type Judged, type Lesson } from "@/lib/lesson";
import { forFamily } from "@/server/db/family-scope";
import { ASSIGNMENT_TYPE, readAssignment } from "./assignment";

const LESSON_TYPE = "jarvis.lesson";
const JUDGED_TASKS = 500;
export class StaleLessonError extends Error {}
const stale = () => new StaleLessonError("Урок уже змінився. Перечитай і спробуй ще раз.");

const payloadSchema = z.strictObject({
  version: z.int().positive(), owners: z.array(z.enum(["claude", "codex"])).min(1),
  versions: z.array(z.strictObject({ text: z.string().min(1), at: z.iso.datetime() })).min(1),
  off: z.literal(true).optional(),
  source: z.strictObject({ roomId: z.uuid(), task: z.string(), pr: z.int().positive().optional() }).optional(),
});

/** Newest first. Lessons from a discussion that has since become private are left out. */
export async function listLessons(familyId: string): Promise<Lesson[]> {
  const db = forFamily(familyId);
  const { data, error } = await db.select("jobs", "id, payload").eq("type", LESSON_TYPE)
    .order("created_at", { ascending: false }).limit(200).returns<{ id: string; payload: unknown }[]>();
  if (error) throw new Error("Не вдалося прочитати уроки.");
  const all = (data ?? []).map((r): Lesson => ({ id: r.id, ...payloadSchema.parse(r.payload) }));
  const rooms = [...new Set(all.flatMap(l => l.source?.roomId ?? []))];
  if (!rooms.length) return all;
  const hidden = await db.select("jobs", "id").eq("type", BRAINSTORM_TYPE).in("id", rooms).eq("payload->>private", "true").returns<{ id: string }[]>();
  if (hidden.error) throw new Error("Не вдалося прочитати уроки.");
  const closed = new Set((hidden.data ?? []).map(r => r.id));
  return all.filter(l => !l.source || !closed.has(l.source.roomId));
}

/** The rules in force for one agent, for the text of its next task. */
export async function rulesFor(familyId: string) {
  const active = (await listLessons(familyId)).filter(l => !l.off);
  return (owner: DevOwner) => active.filter(l => l.owners.includes(owner)).map(lessonText);
}

/** Repeating with the same id changes nothing. */
export async function addLesson(familyId: string, input: { id: string; text: string; owners: DevOwner[]; source?: Lesson["source"] }) {
  const known = await listLessons(familyId);
  if (known.some(l => l.id === input.id)) return;
  if (known.filter(l => !l.off).length >= MAX_LESSONS) throw new Error(`Уже діє ${MAX_LESSONS} уроків. Вимкни зайві.`);
  const payload = payloadSchema.parse({ version: 1, owners: input.owners, versions: [{ text: input.text.trim(), at: new Date().toISOString() }], ...(input.source ? { source: input.source } : {}) });
  const { error } = await forFamily(familyId).insert("jobs", { id: input.id, type: LESSON_TYPE, status: "done", payload });
  if (error && error.code !== "23505") throw new Error("Урок не збережено.");
}

export type LessonChange = { kind: "edit"; text: string } | { kind: "restore"; index: number } | { kind: "owners"; owners: DevOwner[] } | { kind: "off" } | { kind: "on" };

/** Earlier wordings stay, so a change that made things worse can be undone; restoring adds a new version. */
export function applyLesson(l: Lesson, change: LessonChange, now: string): Lesson {
  const next = { ...l, version: l.version + 1 };
  if (change.kind === "off") return { ...next, off: true };
  if (change.kind === "on") return { ...next, off: undefined };
  if (change.kind === "owners") return { ...next, owners: change.owners };
  const text = change.kind === "edit" ? change.text.trim() : l.versions[change.index]?.text;
  if (!text) throw stale();
  return { ...next, versions: text === lessonText(l) ? l.versions : [...l.versions, { text, at: now }] };
}

export async function changeLesson(familyId: string, id: string, seen: number, change: LessonChange) {
  const all = await listLessons(familyId);
  const cur = all.find(l => l.id === id);
  if (!cur || cur.version !== seen) throw stale();
  if (change.kind === "on" && all.filter(l => !l.off).length >= MAX_LESSONS) throw new Error(`Уже діє ${MAX_LESSONS} уроків. Вимкни зайві.`);
  const { id: _id, ...payload } = applyLesson(cur, change, new Date().toISOString());
  const { data, error } = await forFamily(familyId).update("jobs", { payload }).eq("type", LESSON_TYPE).eq("id", id).eq("payload->>version", String(seen)).select("id");
  if (error) throw new Error("Урок не збережено.");
  if (data?.length !== 1) throw stale();
}

/** Forgets the lesson with all its wordings. */
export async function deleteLesson(familyId: string, id: string) {
  const { error } = await forFamily(familyId).delete("jobs").eq("type", LESSON_TYPE).eq("id", id);
  if (error) throw new Error("Урок не видалено.");
}

type Log = Awaited<ReturnType<typeof readAssignment>>["events"];
/** Every submitted result with its last word: accepted, or returned, also when it was returned after acceptance. */
export function judge(events: Log, withdrawn: string): Judged[] {
  const out: Judged[] = [];
  let open: Judged | null = null, settled = false;
  const close = () => { if (open && settled) out.push(open); open = null; settled = false; };
  for (const { actor, at, command: c } of events) {
    if (c.kind === "submit" && (actor === "claude" || actor === "codex")) { close(); open = { owner: actor, at, returned: false }; }
    else if (c.kind === "verify") settled = true;
    else if (c.kind === "revise" && open) {
      if (c.reason !== withdrawn) { open.returned = true; settled = true; }
      close();
    }
  }
  close();
  return out;
}

export async function judgedResults(familyId: string, withdrawn: string): Promise<Judged[]> {
  const { data, error } = await forFamily(familyId).select("jobs", "payload").eq("type", ASSIGNMENT_TYPE)
    .order("created_at", { ascending: false }).limit(JUDGED_TASKS).returns<{ payload: unknown }[]>();
  if (error) throw new Error("Не вдалося прочитати журнал завдань.");
  const logs = await Promise.all((data ?? []).map(r => readAssignment({ read: async () => r.payload, commit: async () => false })));
  return logs.flatMap(l => judge(l.events, withdrawn));
}
