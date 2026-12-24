import "server-only";
import { createHash } from "node:crypto";
import { GROWTH_FLAGS } from "@/lib/youtube-growth/flags";
import {
  completenessOf, importPreviewSchema, lastFinishedDay, studioViewSchema,
  type Channel, type ImportList, type ImportPreview, type ImportReceipt, type ImportSummary, type Kind, type Period, type Report, type StudioView,
} from "@/lib/youtube-growth/contracts";
import { STUDIO_TABLE_LIMIT, measuredDays, parseStudio, periodFromName, studioReports, type StudioExport } from "@/lib/youtube-growth/studio";
import { forFamily } from "@/server/db/family-scope";
import { getYouTubeSettings } from "@/server/youtube/settings";
import { GrowthAuthError } from "../auth/google";
import type { Actor } from "../auth/flow";
import { knownVideos, type KnownVideo } from "../catalog/known";
import { belongsTo, commitBatch, importedElsewhere, listBatches, purgeGrowth, readReport, stageBatch, type StoredBatch } from "../store/batches";
import { setChecksum, unpack, type Upload } from "./files";

/** The preview belongs to one browser. Only the hash of its cookie is stored. */
export const sessionRef = (cookie: string) => createHash("sha256").update(`growth-import:${cookie}`).digest("hex");

/** Studio files need no analytics key, only the channel the family publishes to. */
async function channelOf(familyId: string, kind: Kind): Promise<Channel> {
  if (!GROWTH_FLAGS.imports) throw new GrowthAuthError("feature_off");
  const settings = await getYouTubeSettings(familyId, kind);
  if (!settings) throw new GrowthAuthError("no_channel");
  return { kind, channelId: settings.channelId };
}

const viewsOf = (level: { metrics: string[]; rows: { cells: { value: number | null }[] }[] } | null): number | null => {
  const i = level?.metrics.indexOf("views") ?? -1;
  const values = i < 0 ? [] : level!.rows.flatMap(r => r.cells[i]?.value ?? []);
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
};
function summarize(e: StudioExport, ids: string[], known: ReadonlyMap<string, KnownVideo>): ImportSummary {
  const measured = measuredDays(e), unknown = ids.filter(id => !known.has(id));
  return {
    files: e.files.map(({ name, role, rows, unknownColumns }) => ({ name, role, rows, unknownColumns })),
    views: { total: viewsOf(e.total && { metrics: e.total.metrics, rows: [e.total] }), videos: viewsOf(e.videos), days: viewsOf(e.days) },
    videos: ids.length, knownVideos: ids.length - unknown.length,
    unknownVideos: unknown.slice(0, 20).map(videoId => ({ videoId, title: e.about.get(videoId)?.title ?? "" })),
    firstDay: measured?.from ?? null, lastDay: measured?.to ?? null,
  };
}

const rowKey = (row: Report["rows"][number]) => JSON.stringify(["videoId" in row ? row.videoId : null, "date" in row ? row.date : null]);
/** What would be different from the version on screen, level by level. */
async function changesFrom(familyId: string, channel: Channel, live: StoredBatch, next: Report[]) {
  const changes = [];
  for (const profile of ["studio_total", "studio_videos", "studio_chart", "studio_days"] as const) {
    const before = (await readReport(familyId, channel, live, profile))?.report, after = next.find(r => r.profile === profile);
    // By metric name: another set of columns must not look like changed numbers.
    const read = (r: Report | undefined) => new Map(r?.rows.map(row => [rowKey(row), JSON.stringify(row.cells.map((c, i) => [r.columns[i]!.metric, c]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))]));
    const old = read(before), now = read(after);
    const change = { profile, added: [...now.keys()].filter(k => !old.has(k)).length, removed: [...old.keys()].filter(k => !now.has(k)).length, changed: [...now].filter(([k, v]) => old.has(k) && old.get(k) !== v).length };
    if (change.added || change.removed || change.changed) changes.push(change);
  }
  return changes;
}

export interface Answers { period: Period | null; manualMatch: boolean }

/** Reads, checks and puts aside. What is on screen does not change here. */
export async function previewImport(actor: Actor, kind: Kind, uploads: Upload[], answers: Answers, session: string, now = new Date()): Promise<ImportPreview> {
  const { familyId } = actor, channel = await channelOf(familyId, kind);
  // Forgotten previews go away here too, without waiting for the nightly cleaning.
  await purgeGrowth(forFamily(familyId).client, 20).catch(() => undefined);
  const files = unpack(uploads);
  if (files.problems.length) return { state: "rejected", problems: files.problems };
  const parsed = parseStudio(files.texts);
  if (!parsed.ok) return { state: "rejected", problems: parsed.problems };
  const data = parsed.value, checksum = setChecksum(data, files.sums);

  // The name of a file proves nothing about the channel; the videos inside do.
  const known = await knownVideos(familyId);
  const ids = [...new Set([...(data.videos?.rows ?? []), ...(data.chart?.rows ?? [])].map(r => r.videoId))];
  if (ids.some(id => known.has(id) && known.get(id)!.kind !== kind) || await importedElsewhere(familyId, channel, checksum)) throw new GrowthAuthError("wrong_channel");
  const summary = summarize(data, ids, known), manualMatch = summary.knownVideos === 0;

  const measured = measuredDays(data), named = periodFromName(uploads.map(u => u.name));
  const fits = (p: Period | null) => p !== null && p.from <= lastFinishedDay(now) && (!measured || (p.from <= measured.from && measured.to <= p.to));
  const period = answers.period ?? named;
  // Days in the files show where the numbers end, not which dates were chosen in Studio.
  const needs = [...(fits(period) ? [] : ["period" as const]), ...(manualMatch && !answers.manualMatch ? ["channel" as const] : [])];
  if (needs.length || !period) return { state: "question", needs, suggested: fits(period) ? period : fits(named) ? named : measured, summary };

  const reports = studioReports(data, channel, period, now, manualMatch);
  if (!reports?.length) throw new GrowthAuthError("invalid_data");
  const live = (await listBatches(familyId, channel, "studio")).find(b => b.period.from === period.from && b.period.to === period.to);
  if (live?.revision && live.checksum === checksum) return { state: "unchanged", period, revision: live.revision, importedAt: live.retrievedAt };

  const changes = live ? await changesFrom(familyId, channel, live, reports) : [];
  const staged = await stageBatch(familyId, { channel, reports, checksum, createdBy: actor.userId, sessionRef: sessionRef(session), details: data.about });
  // The chart shows picked videos only, so it does not decide what is covered.
  const main = reports.find(r => r.profile !== "studio_chart") ?? reports[0]!;
  return importPreviewSchema.parse({
    state: "ready", batchId: staged.batchId, until: staged.stagedUntil, period, summary, coverage: main.coverage, complete: completenessOf(main) === "complete",
    manualMatch, cut: (data.videos?.rows.length ?? 0) >= STUDIO_TABLE_LIMIT, expected: live?.revision ?? 0, changes,
  });
}

export async function commitImport(actor: Actor, kind: Kind, batchId: string, expected: number, session: string): Promise<ImportReceipt> {
  if (!await belongsTo(actor.familyId, await channelOf(actor.familyId, kind), batchId)) throw new GrowthAuthError("not_found");
  const done = await commitBatch(actor.familyId, batchId, expected, sessionRef(session));
  switch (done.result) {
    case "committed": case "unchanged": return { result: done.result, batchId: done.batchId, revision: done.revision };
    case "version_conflict": throw new GrowthAuthError("version_conflict");
    case "other_channel": case "connection_changed": throw new GrowthAuthError("wrong_channel");
    case "empty": throw new GrowthAuthError("invalid_data");
    case "not_found": throw new GrowthAuthError("not_found");
  }
}

export async function listImports(familyId: string, kind: Kind): Promise<ImportList> {
  const batches = await listBatches(familyId, await channelOf(familyId, kind), "studio");
  return batches.flatMap(b => (b.revision ? [{ id: b.id, period: b.period, revision: b.revision, importedAt: b.retrievedAt }] : []));
}

/** Studio as a source of its own: the live reading knows nothing about it. */
export async function readImport(familyId: string, kind: Kind, id: string): Promise<StudioView> {
  const channel = await channelOf(familyId, kind), batch = (await listBatches(familyId, channel, "studio")).find(b => b.id === id);
  if (!batch) throw new GrowthAuthError("not_found");
  const parts = (await Promise.all((["studio_total", "studio_videos", "studio_chart", "studio_days"] as const).map(p => readReport(familyId, channel, batch, p)))).filter(p => p !== null);
  const titles = Object.fromEntries(parts.flatMap(p => [...p.details].flatMap(([videoId, d]) => (d.title ? [[videoId, d.title] as const] : []))));
  const view = studioViewSchema.safeParse({ ...channel, id, period: batch.period, reports: parts.map(p => p.report), titles });
  if (!view.success) throw new GrowthAuthError("invalid_data");
  return view.data;
}
