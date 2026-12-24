import "server-only";
import { digestContentSchema, digestSchema, lastFullWeek, runSchema, type Action, type Digest, type DigestContent, type Kind, type Reports, type Run, type Task, type TopicCard } from "@/lib/youtube-growth/contracts";
import { addDays, contains, youtubeDay, type Period } from "@/lib/youtube-growth/contracts/period";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import { documentId } from "@/server/audiobooks/store";
import { forFamily } from "@/server/db/family-scope";
import { getYouTubeSettings } from "@/server/youtube/settings";
import { GrowthAuthError } from "../auth/google";
import { listActions } from "../editorial/actions";
import { listTopics } from "../research/topics";
import { readWeekCosts } from "./costs";

/**
 * The weekly report of one channel (YT-13): one `jobs` row per channel and week, already done, so no worker
 * runs it. Nothing is sent anywhere, no model and no Google is asked, and no Google number is kept.
 */
const rowType = (kind: Kind) => `youtube.growth.digest.${kind}`, runType = (kind: Kind) => `youtube.growth.runs.${kind}`;
export const digestId = (familyId: string, kind: Kind, from: string) => documentId(JSON.stringify([rowType(kind), familyId, from]));
const failed = (error: { code?: string } | null) => { if (error) { console.error(`growth reports: ${error.code ?? "unknown"}`); throw new GrowthAuthError("storage_unavailable"); } };
const OWNER = "Тато", SCHEDULE = "schedule";

/** When this decision needs somebody, or null when it is over. */
function dueOf(a: Action, byDefault: string): string | null {
  if (a.status === "closed" || a.status === "rejected") return null;
  if (a.status === "deferred") return a.dueAt;
  return a.status === "observed" && a.evidence ? addDays(a.evidence.day, a.plan.days) : byDefault;
}
export function planTasks(actions: Action[], topics: TopicCard[], week: Period): Pick<DigestContent, "decided" | "priorities" | "next"> {
  const horizon = addDays(week.to, 7);
  const tasks: Task[] = [
    ...actions.flatMap((a): Task[] => { const due = dueOf(a, horizon); return due ? [{ type: "decision", id: a.id, videoId: a.videoId, title: a.title || `Відео ${a.videoId}`, status: a.status, owner: OWNER, due }] : []; }),
    ...topics.flatMap((t): Task[] => t.status === "draft" || (t.status === "deferred" && t.dueAt) ? [{ type: "topic", id: t.id, title: t.topic?.title ?? t.research.query, status: t.status as "draft" | "deferred", owner: t.topic?.owner ?? OWNER, due: t.dueAt ?? horizon }] : []),
  ].sort((a, b) => a.due.localeCompare(b.due) || a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
  const priorities = tasks.filter(t => t.due <= horizon).slice(0, 3);
  return {
    priorities, next: tasks.filter(t => !priorities.includes(t)).slice(0, 10),
    decided: actions.filter(a => { const day = youtubeDay(new Date(a.updatedAt)); return contains(week, { from: day, to: day }); }).map(a => ({ id: a.id, videoId: a.videoId, title: a.title || `Відео ${a.videoId}`, status: a.status })),
  };
}
async function gather(familyId: string, kind: Kind, week: Period): Promise<DigestContent> {
  const [costs, actions, topics] = await Promise.allSettled([readWeekCosts(familyId, kind, week), listActions(familyId, kind), listTopics(familyId, kind)]);
  const gaps = ([["costs", costs], ["decisions", actions], ["topics", topics]] as const).filter(([, r]) => r.status === "rejected").map(([name]) => name);
  return digestContentSchema.parse({ gaps, costs: costs.status === "fulfilled" ? costs.value : null, ...planTasks(actions.status === "fulfilled" ? actions.value : [], topics.status === "fulfilled" ? topics.value : [], week) });
}

interface Row { id: string; payload: unknown }
const toDigest = (row: Row | null, kind: Kind): Digest | null => (row && digestSchema.safeParse({ ...(row.payload as object), id: row.id, kind }).data) ?? null;
const pack = ({ week, revision, content, revisions }: Omit<Digest, "id" | "kind">) => ({ week, revision, content, revisions });
async function readDigest(familyId: string, kind: Kind, id: string): Promise<Digest | null> {
  const { data, error } = await forFamily(familyId).select("jobs", "id,payload").eq("id", id).eq("type", rowType(kind)).maybeSingle<Row>();
  failed(error);
  return toDigest(data, kind);
}

/** Running it twice changes nothing. Facts that came later make the next revision of the same report. */
export async function refreshDigest(familyId: string, kind: Kind, from: string, by = SCHEDULE, now = new Date()): Promise<Digest> {
  if (!GROWTH_FLAGS.reports) throw new GrowthAuthError("feature_off");
  const week = { from, to: addDays(from, 6) }, id = digestId(familyId, kind, from), scope = forFamily(familyId);
  if (week.to > lastFullWeek(now).to) throw new GrowthAuthError("invalid_period");
  const content = await gather(familyId, kind, week);
  for (let attempt = 0; attempt < 3; attempt++) {
    const old = await readDigest(familyId, kind, id);
    if (!old) {
      const { error } = await scope.insert("jobs", { id, type: rowType(kind), status: "done", payload: pack({ week, revision: 1, content, revisions: [{ revision: 1, at: now.toISOString(), by }] }) });
      if (error && error.code !== "23505") failed(error);
      continue;
    }
    if (JSON.stringify(old.content) === JSON.stringify(content)) return old;
    // A part that can't be read now must not wipe out what the report already has.
    if (content.gaps.some(g => !old.content.gaps.includes(g))) throw new GrowthAuthError("storage_unavailable");
    const revision = old.revision + 1, payload = pack({ week, revision, content, revisions: [...old.revisions, { revision, at: now.toISOString(), by }].slice(-20) });
    const { error } = await scope.update("jobs", { payload }).eq("id", id).eq("type", rowType(kind)).eq("payload->>revision", String(old.revision)).select("id").returns<{ id: string }[]>();
    failed(error);
  }
  const saved = await readDigest(familyId, kind, id);
  if (!saved) throw new GrowthAuthError("storage_unavailable");
  return saved;
}

export async function readReports(familyId: string, kind: Kind, now = new Date()): Promise<Reports> {
  if (!GROWTH_FLAGS.reports) throw new GrowthAuthError("feature_off");
  const scope = forFamily(familyId);
  const [digests, runs] = await Promise.all([
    scope.select("jobs", "id,payload").eq("type", rowType(kind)).order("created_at", { ascending: false }).limit(60).returns<Row[]>(),
    scope.select("jobs", "id,payload").eq("type", runType(kind)).limit(1).returns<Row[]>(),
  ]);
  failed(digests.error); failed(runs.error);
  return { week: lastFullWeek(now), digests: (digests.data ?? []).flatMap(r => toDigest(r, kind) ?? []).sort((a, b) => b.week.from.localeCompare(a.week.from)), runs: runsOf(runs.data?.[0]) };
}
const runsOf = (row?: Row): Run[] => ((row?.payload as { runs?: unknown[] } | undefined)?.runs ?? []).flatMap(r => runSchema.safeParse(r).data ?? []);

/** Every night: last week's report if there is none yet, and a line about the run itself (T17). */
export async function nightlyReports(familyIds: string[], cleanup: Run["cleanup"], now = new Date()): Promise<void> {
  if (!GROWTH_FLAGS.reports) return;
  for (const familyId of familyIds) for (const kind of ["kids", "adult"] as const) {
    try {
      if (!await getYouTubeSettings(familyId, kind)) continue;
      const { from } = lastFullWeek(now), scope = forFamily(familyId);
      const digest: Run["digest"] = await readDigest(familyId, kind, digestId(familyId, kind, from)).then(old => old ? "present" as const : refreshDigest(familyId, kind, from, SCHEDULE, now).then(() => "made" as const)).catch(() => "failed" as const);
      const id = documentId(JSON.stringify([runType(kind), familyId])), { data, error } = await scope.select("jobs", "id,payload").eq("id", id).maybeSingle<Row>();
      failed(error);
      const payload = { runs: [{ at: now.toISOString(), cleanup, digest }, ...runsOf(data ?? undefined)].slice(0, 14) };
      failed((data ? await scope.update("jobs", { payload }).eq("id", id) : await scope.insert("jobs", { id, type: runType(kind), status: "done", payload })).error);
    } catch (e) { console.error("youtube growth nightly", { kind, errorType: (e as Error).name }); }
  }
}
