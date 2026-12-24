import "server-only";
import { z } from "zod";
import { checkReport, samePeriod, type Cell, type Channel, type GrowthErrorCode, type Period, type Profile, type Report, type Source } from "@/lib/youtube-growth/contracts";
import { forFamily, type FamilyScope } from "@/server/db/family-scope";
import { connectionId } from "../auth/connection";
import { GrowthAuthError } from "../auth/google";

/** What went wrong while storing. The message is ours and never holds data. */
export class GrowthStoreError extends GrowthAuthError {
  constructor(code: Extract<GrowthErrorCode, "storage_unavailable" | "invalid_data" | "wrong_channel">) { super(code); }
}
const failed = (error: { code?: string } | null) => { if (error) { console.error(`growth store: ${error.code ?? "unknown"}`); throw new GrowthStoreError("storage_unavailable"); } };

const PAGE = 1000;
/** A video as Studio describes it. It is stored with the numbers and disappears with them. */
export interface VideoDetails { title?: string; publishedAt?: string; durationSeconds?: number }

export interface NewBatch {
  channel: Channel;
  reports: Report[];
  /** Of the original content, so the same files under another name are the same batch. */
  checksum: string;
  /** Which analytics connection answered. Required for Google data, absent for Studio. */
  connectionVersion?: string;
  expiresAt?: Date;
  createdBy?: string;
  /** SHA-256 of the session a preview belongs to. */
  sessionRef?: string;
  details?: ReadonlyMap<string, VideoDetails>;
}
interface FactRow { row_no: number; day: string | null; video_id: string | null; key: string | null; cells: Cell[]; details: VideoDetails | null }
type Head = Omit<Report, "rows" | "revision">;

/** Which column of `growth_facts` holds the dimension. The curve belongs to the video named in its header. */
function toFact(report: Report, row: Report["rows"][number], i: number, details?: NewBatch["details"]) {
  const videoId = "videoId" in row ? row.videoId : report.profile === "retention" ? report.videoId : null;
  const key = "trafficSource" in row ? row.trafficSource : "playlistId" in row ? row.playlistId : "elapsedRatio" in row ? String(row.elapsedRatio) : null;
  return {
    profile: report.profile, row_no: i, day: "date" in row ? row.date : null, video_id: videoId, key, cells: row.cells,
    details: report.profile === "studio_videos" && videoId ? details?.get(videoId) ?? null : null,
  };
}
function fromFact(profile: Profile, f: FactRow) {
  const cells = f.cells;
  switch (profile) {
    case "summary": case "studio_total": return { cells };
    case "day": case "studio_days": return { date: f.day, cells };
    case "video": case "studio_videos": return { videoId: f.video_id, cells };
    case "reach": case "studio_chart": return { date: f.day, videoId: f.video_id, cells };
    case "traffic": return { trafficSource: f.key, cells };
    case "playlist": return { playlistId: f.key, cells };
    case "retention": return { elapsedRatio: Number(f.key), cells };
  }
}

/**
 * Puts a checked set of reports aside. Nobody sees it before `commitBatch`, and it disappears by itself
 * when it is not committed in time.
 */
export async function stageBatch(familyId: string, input: NewBatch, scope: FamilyScope = forFamily(familyId)): Promise<{ batchId: string; stagedUntil: string }> {
  const { channel, reports } = input;
  const first = reports[0];
  if (!first) throw new GrowthStoreError("invalid_data");
  for (const report of reports) {
    const checked = checkReport(report, channel);
    if (!checked.ok) throw new GrowthStoreError(checked.code);
    if (report.source !== first.source || !samePeriod(report.requested, first.requested)) throw new GrowthStoreError("invalid_data");
  }
  // Two curves are two batches: a header is found by its profile.
  if (new Set(reports.map(r => r.profile)).size !== reports.length) throw new GrowthStoreError("invalid_data");
  const google = first.source !== "studio";
  if (google !== (input.connectionVersion !== undefined) || google !== (input.expiresAt !== undefined)) throw new GrowthStoreError("invalid_data");

  const heads = reports.map(r => Object.fromEntries(Object.entries(r).filter(([name]) => name !== "rows" && name !== "revision")));
  const { data, error } = await scope.insert("growth_batches", {
    kind: channel.kind, channel_id: channel.channelId, source: first.source,
    connection_id: google ? connectionId(familyId, channel.kind) : null, connection_version: input.connectionVersion ?? null,
    period_from: first.requested.from, period_to: first.requested.to, checksum: input.checksum, reports: heads,
    // The oldest answer counts, or a slow set would outlive its 30 days.
    retrieved_at: reports.map(r => r.retrievedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0], expires_at: input.expiresAt?.toISOString() ?? null,
    created_by: input.createdBy ?? null, session_ref: input.sessionRef ?? null,
  }).select("id,staged_until").single<{ id: string; staged_until: string }>();
  failed(error);
  const batchId = data!.id;
  try {
    for (const report of reports) {
      for (let i = 0; i < report.rows.length; i += PAGE) {
        const rows = report.rows.slice(i, i + PAGE).map((row, n) => ({ batch_id: batchId, ...toFact(report, row, i + n, input.details) }));
        failed((await scope.insert("growth_facts", rows)).error);
      }
    }
  } catch (e) {
    await discardBatch(familyId, batchId, scope).catch(() => undefined);
    throw e;
  }
  return { batchId, stagedUntil: new Date(data!.staged_until).toISOString() };
}

/** Only a batch that nobody has seen yet. */
export async function discardBatch(familyId: string, batchId: string, scope: FamilyScope = forFamily(familyId)): Promise<void> {
  failed((await scope.delete("growth_batches").eq("id", batchId).eq("status", "staged")).error);
}

const commitResult = z.discriminatedUnion("result", [
  z.object({ result: z.literal("committed"), batchId: z.uuid(), revision: z.int().positive() }),
  /** The same files as the ones on screen. */
  z.object({ result: z.literal("unchanged"), batchId: z.uuid(), revision: z.int().positive() }),
  z.object({ result: z.literal("version_conflict"), revision: z.int().nonnegative() }),
  /** These files were already imported for the family's other channel. */
  z.object({ result: z.literal("other_channel") }),
  /** Analytics was switched off or connected anew in the meantime. */
  z.object({ result: z.literal("connection_changed") }),
  z.object({ result: z.literal("not_found") }),
  z.object({ result: z.literal("empty") }),
]);
export type CommitResult = z.infer<typeof commitResult>;

/** Replaces the visible version in one step, or leaves it as it was. `expected` is the revision the parent was shown, 0 for none. */
export async function commitBatch(familyId: string, batchId: string, expected: number, sessionRef: string | null = null, scope: FamilyScope = forFamily(familyId)): Promise<CommitResult> {
  const { data, error } = await scope.client.rpc("growth_commit_batch", { p_family: familyId, p_batch: batchId, p_expected: expected, p_session: sessionRef });
  failed(error);
  const parsed = commitResult.safeParse(data);
  if (!parsed.success) throw new GrowthStoreError("storage_unavailable");
  return parsed.data;
}

export interface StoredBatch { id: string; source: Source; period: Period; checksum: string; revision: number | null; retrievedAt: string; heads: Head[] }
interface BatchRow { id: string; source: Source; period_from: string; period_to: string; checksum: string; revision: number | null; retrieved_at: string; reports: Head[] }
const COLUMNS = "id,source,period_from,period_to,checksum,revision,retrieved_at,reports";
const toBatch = (r: BatchRow): StoredBatch => ({
  id: r.id, source: r.source, period: { from: r.period_from, to: r.period_to }, checksum: r.checksum, revision: r.revision, retrievedAt: new Date(r.retrieved_at).toISOString(), heads: r.reports,
});

/** The visible versions of one channel, the latest period first. Google data needs the connection it was read with. */
export async function listBatches(familyId: string, channel: Channel, source: Source, connectionVersion?: string, scope: FamilyScope = forFamily(familyId)): Promise<StoredBatch[]> {
  let query = scope.select("growth_batches", COLUMNS).eq("kind", channel.kind).eq("channel_id", channel.channelId).eq("source", source).eq("status", "committed");
  if (source !== "studio") {
    if (!connectionVersion) return [];
    query = query.eq("connection_version", connectionVersion).gt("expires_at", new Date().toISOString());
  }
  const { data, error } = await query.order("period_to", { ascending: false }).order("period_from", { ascending: false }).limit(100).returns<BatchRow[]>();
  failed(error);
  return (data ?? []).map(toBatch);
}

/** Whether these very files already belong to the family's other channel. */
export async function importedElsewhere(familyId: string, channel: Channel, checksum: string, scope: FamilyScope = forFamily(familyId)): Promise<boolean> {
  const { data, error } = await scope.select("growth_batches", "id").eq("checksum", checksum).eq("source", "studio").neq("status", "staged").neq("channel_id", channel.channelId).limit(1).returns<{ id: string }[]>();
  failed(error);
  return !!data?.length;
}

/** Whether a batch, seen or not, is of this channel. */
export async function belongsTo(familyId: string, channel: Channel, batchId: string, scope: FamilyScope = forFamily(familyId)): Promise<boolean> {
  const { data, error } = await scope.select("growth_batches", "id").eq("id", batchId).eq("kind", channel.kind).eq("channel_id", channel.channelId).maybeSingle<{ id: string }>();
  failed(error);
  return data !== null;
}

/** A preview, for the session that made it. */
export async function stagedBatch(familyId: string, channel: Channel, batchId: string, sessionRef: string, scope: FamilyScope = forFamily(familyId)): Promise<StoredBatch | null> {
  const { data, error } = await scope.select("growth_batches", COLUMNS).eq("id", batchId).eq("kind", channel.kind).eq("channel_id", channel.channelId)
    .eq("status", "staged").eq("session_ref", sessionRef).gt("staged_until", new Date().toISOString()).maybeSingle<BatchRow>();
  failed(error);
  return data ? toBatch(data) : null;
}

/** One report with all its rows, checked again on the way out. Null when the batch has no such report. */
export async function readReport(familyId: string, channel: Channel, batch: StoredBatch, profile: Profile, scope: FamilyScope = forFamily(familyId)): Promise<{ report: Report; details: Map<string, VideoDetails> } | null> {
  const head = batch.heads.find(h => h.profile === profile);
  if (!head) return null;
  const rows: FactRow[] = [];
  for (;;) {
    const { data, error } = await scope.select("growth_facts", "row_no,day,video_id,key,cells,details").eq("batch_id", batch.id).eq("profile", profile)
      .gte("row_no", rows.length).order("row_no", { ascending: true }).limit(PAGE).returns<FactRow[]>();
    failed(error);
    rows.push(...data ?? []);
    if (!data || data.length < PAGE) break;
  }
  const checked = checkReport({
    ...head, rows: rows.map(r => fromFact(profile, r)),
    // A preview has no number yet; it would become at least the first.
    revision: { mode: "stored", revision: batch.revision ?? 1, checksum: batch.checksum },
  }, channel);
  if (!checked.ok) throw new GrowthStoreError(checked.code);
  return { report: checked.value, details: new Map(rows.flatMap(r => r.video_id && r.details ? [[r.video_id, r.details] as const] : [])) };
}

/** Deletes everything past its time, for every family. Returns how many batches went away. */
export async function purgeGrowth(client: FamilyScope["client"], limit = 200): Promise<number> {
  const { data, error } = await client.rpc("growth_purge", { p_limit: limit });
  failed(error);
  return Number(data ?? 0);
}
